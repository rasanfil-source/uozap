import fs from 'node:fs';
import { auth, sheets } from '@googleapis/sheets';
import { haltedStatus, norm, sleep } from './util.js';
import { normalizePoll, parsePollCell, pollValue } from './poll.js';

function samePoll(row, cell) {
  if (Object.hasOwn(row,'pollCell')) return Object.is(row.pollCell,cell??'');
  if (row.pollError) return false;
  try { return JSON.stringify(parsePollCell(cell)) === JSON.stringify(row.poll??null); }
  catch { return false; }
}

const tabName = name => ['Messaggi','Rubrica','Gruppi'].includes(name) ? name : "'" + name.replaceAll("'", "''") + "'";

const HEADERS = {
  messages: ['Data e ora (gg/mm/aaaa hh:mm)', 'Destinatario', 'Testo', 'Stato', 'Esito', 'ID', 'Azione'],
  contacts: ['Nome', 'Numero con prefisso (es. +39 333 1234567) oppure nome esatto del gruppo'],
  groups: ['Nome gruppo', 'ID gruppo', 'Aggiornato'],
};

// Separate per-instance rolling windows. Leave capacity for the panel and alarm.
class SheetBudget {
  constructor(now = Date.now, wait = sleep) {
    this.now = now;
    this.wait = wait;
    this.calls = { read: [], write: [] };
  }
  async take(kind) {
    const calls = this.calls[kind];
    for (;;) {
      const now = this.now();
      while (calls.length && calls[0] <= now - 60000) calls.shift();
      if (calls.length < 48) { calls.push(now); return; }
      if(this.interactive)throw Object.assign(Error("Quota temporanea"),{code:429});
      await this.wait(60000 - (now - calls[0]));
    }
  }
}

export class GoogleSheet {
  budget = new SheetBudget();
  metrics = { reads: 0, writes: 0, retries: 0, errors: 0, elapsedMs: 0 };
  verifiesClaims = true;
  constructor(cfg, log, { credentialsJson, sheetsOnly = false } = {}) {
    this.cfg = cfg;
    this.budget.interactive = cfg.interactive;
    this.log = log;
    let credentials;
    try {
      credentials = JSON.parse(credentialsJson ?? fs.readFileSync(cfg.keyFile, 'utf8'));
    } catch (e) {
      throw new Error(e.code === 'ENOENT' ? 'File della chiave Google assente' : 'Chiave Google non leggibile');
    }
    const client = sheetsOnly ? new auth.JWT({
      email: credentials.client_email, key: credentials.private_key,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    }) : new auth.GoogleAuth({
      credentials,
      scopes:
        ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/datastore'],
    });
    this.authClient = sheetsOnly ? { getClient: async () => client } : client;
    this.projectId = cfg.googleProjectId || credentials.project_id;
    this.api = sheets({ version: 'v4', auth: client, timeout: 20000, retry: false });
    this.id = cfg.sheetId;
    // Count actual calls, excluding throttle waits. Never log request data.
    for (const resource of [this.api.spreadsheets, this.api.spreadsheets?.values]) {
      for (const method of ['get','batchGet','batchGetByDataFilter','batchUpdate','batchUpdateByDataFilter','clear','update','append']) {
        if (typeof resource?.[method] !== 'function') continue;
        const call = resource[method].bind(resource);
        resource[method] = async (...args) => {
          const start = Date.now();
          this.metrics[method === 'get' || method === 'batchGet' || method === 'batchGetByDataFilter' ? 'reads' : 'writes']++;
          try { return await call(...args); }
          catch (error) { this.metrics.errors++; throw error; }
          finally { this.metrics.elapsedMs += Date.now() - start; }
        };
      }
    }
  }

  async #retry(fn, what, kind = 'read') {
    let lastErr;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await this.budget.take(kind);
        return await fn();
      } catch (e) {
        lastErr = e;
        const code = e?.response?.status ?? e?.code;
        if(this.cfg.interactive && Number(code)===429)break;
        const transient = code === 429 || (typeof code === 'number' && code >= 500) || e?.code === 'ECONNRESET' || e?.code === 'ETIMEDOUT';
        if (!transient || attempt === 3) break;
        this.metrics.retries++;
        await this.budget.wait(code === 429 ? 60000 : 1500 * 2 ** attempt);
      }
    }
    const status = lastErr?.response?.status ?? lastErr?.code;
    const failure = new Error(`Google Fogli (${what}): ${lastErr?.message ?? lastErr}`);
    if (Number.isInteger(status)) failure.httpStatus = status;
    throw failure;
  }

  /** Crea le schede mancanti con le intestazioni. */
  async ensureTabs() {
    const meta = await this.#retry(() => this.api.spreadsheets.get({ spreadsheetId: this.id, fields: 'sheets.properties.title' }), 'apertura foglio');
    const have = new Set((meta.data.sheets || []).map((s) => s.properties.title));
    const wanted = [
      [this.cfg.tabs.messages, HEADERS.messages],
      [this.cfg.tabs.contacts, HEADERS.contacts],
      [this.cfg.tabs.groups, HEADERS.groups],
    ];
    const missing = wanted.filter(([t]) => !have.has(t));
    if (!missing.length) { await this.#actionColumn(); return; }
    await this.#retry(
      () =>
        this.api.spreadsheets.batchUpdate({
          spreadsheetId: this.id,
          requestBody: { requests: missing.map(([title]) => ({ addSheet: { properties: { title } } })) },
        }),
      'creazione schede', 'write',
    );
    await this.#retry(
      () =>
        this.api.spreadsheets.values.batchUpdate({
          spreadsheetId: this.id,
          requestBody: {
            valueInputOption: 'RAW',
            data: missing.map(([title, head]) => ({ range: `${tabName(title)}!A1`, values: [head] })),
          },
        }),
      'intestazioni', 'write',
    );
    this.log.info(`Create le schede: ${missing.map(([t]) => t).join(', ')}`);
    await this.#actionColumn();
  }

  async #actionColumn() {
    const range = `${tabName(this.cfg.tabs.messages)}!G1:G`;
    const response = await this.#retry(() => this.api.spreadsheets.values.get({ spreadsheetId: this.id, range }), 'lettura intestazione');
    const values = response.data.values || [];
    const header = values[0]?.[0];
    if ((header && header !== 'Azione') || (!header && values.slice(1).some(r => r.some(v => v !== '')))) throw new Error('La colonna G è occupata: spostala prima di aggiungere Azione.');
    if (!header) await this.#retry(() => this.api.spreadsheets.values.update({ spreadsheetId: this.id, range: `${tabName(this.cfg.tabs.messages)}!G1`, valueInputOption: 'RAW', requestBody: { values: [['Azione']] } }), 'intestazione', 'write');
  }

  async readMessages() {
    const t = this.cfg.tabs.messages;
    const res = await this.#retry(
      () =>
        this.api.spreadsheets.values.get({
          spreadsheetId: this.id,
          range: `${tabName(t)}!A1:H`,
          valueRenderOption: 'UNFORMATTED_VALUE',
          dateTimeRenderOption: 'SERIAL_NUMBER',
        }),
      'lettura messaggi',
    );
    const [header=[], ...values] = res.data.values || [];
    const rows = values.map((v, i) => this.#message(v, i+2,header[7]));
    return { rows };
  }

  async readRubrica({ display = false } = {}) {
    const t = this.cfg.tabs.contacts;
    const res = await this.#retry(
      () => this.api.spreadsheets.values.get({ spreadsheetId: this.id, range: `${tabName(t)}!A2:B`, valueRenderOption: 'UNFORMATTED_VALUE' }),
      'lettura rubrica',
    );
    const map = new Map(), names = new Map();
    for (const [name, value] of res.data.values || []) {
      if (name !== undefined && value !== undefined && String(name).trim() && String(value).trim()) {
        const key = norm(name), address = String(value).trim();
        // Keep ambiguity local to this name instead of choosing the last entry.
        if (!names.has(key)) names.set(key, String(name).trim());
        map.set(key, map.has(key) && map.get(key) !== address ? null : address);
      }
    }
    return display ? new Map([...map].map(([key,value]) => [names.get(key),value])) : map;
  }

  /** Rilegge stato ed esito della riga con quell'ID (null se non esiste più). */
  #message(v,row,header) {
    let poll = null, pollError = '';
    try { poll = parsePollCell(pollValue(header,v[7],v[5])); } catch (error) { pollError = error.message; }
    return {
      row, date: v[0] ?? '', to: String(v[1] ?? ''), text: String(v[2] ?? ''),
      status: String(v[3] ?? ''), note: String(v[4] ?? ''), id: String(v[5] ?? '').trim(),
      action: String(v[6] ?? '').trim(), poll, pollError, pollCell:v[7]??''
    };
  }

  // Read the full ID column and just the current message in one request.
  // Never reuse a previous recipient's snapshot. A moved row requires a fresh lookup.
  async readClaim(id, row) {
    if (!Number.isSafeInteger(row) || row < 2) return this.get(id);
    const tab = tabName(this.cfg.tabs.messages);
    const {data} = await this.#retry(() => this.api.spreadsheets.values.batchGet({
      spreadsheetId:this.id, ranges:[tab+'!F2:F', tab+'!A'+row+':H'+row,tab+'!H1'],
      valueRenderOption:'UNFORMATTED_VALUE', dateTimeRenderOption:'SERIAL_NUMBER'
    }), 'controllo prenotazione');
    if (data.valueRanges?.length !== 3) throw Error('Verifica prenotazione incompleta');
    const [ids,target,header] = data.valueRanges;
    const matches = (ids.values || []).flatMap((v,i)=>String(v[0] ?? '').trim()===id ? [i+2] : []);
    if (matches.length > 1) throw Error('ID duplicato: invio sospeso');
    if (!matches.length) return null;
    if (matches[0] !== row) return this.get(id);
    const cells = target.values?.[0];
    if (!cells || String(cells[5] ?? '').trim() !== id) return null;
    return this.#message(cells,row,header.values?.[0]?.[0]);
  }

  async get(id) {
    const { rows } = await this.readMessages();
    const hits = rows.filter(r => r.id === id);
    if (hits.length > 1) throw new Error(`ID duplicato ${id}: nessuna scrittura consentita`);
    return hits[0] || null;
  }

  // Bind first, then verify the bound row. A move during binding can only
  // cause a failed match. The write itself addresses the metadata ID.
  async #bindRows(rows, report) {
    const api = this.api.spreadsheets;
    const spreadsheetId = this.id;
    if (this.messageSheetId === undefined) {
      const meta = await this.#retry(() => api.get({spreadsheetId, fields:'sheets(properties(sheetId,title),developerMetadata(metadataId,metadataKey,metadataValue,visibility))'}), 'scheda messaggi').catch(error => { report('SCHEDA', error); throw error; });
      const target = meta.data.sheets.find(s => s.properties.title === this.cfg.tabs.messages);
      this.messageSheetId = target?.properties.sheetId;
      if (this.messageSheetId === undefined) throw new Error('Scheda messaggi assente');
      // Only remove timestamped references from this project, never legacy or active bindings.
      const stale=(target.developerMetadata??[]).filter(m=>m.metadataKey==='ritmo-write' &&
        m.visibility==='PROJECT' && Number.isSafeInteger(m.metadataId) &&
        /^v1:[0-9]{13}$/.test(m.metadataValue) && Number(m.metadataValue.slice(3)) < Date.now()-86400000).slice(0,50);
      if(stale.length){
        try {
          await this.budget.take('write');
          await api.batchUpdate({spreadsheetId,requestBody:{requests:stale.map(({metadataId,metadataKey,metadataValue})=>({
            deleteDeveloperMetadata:{dataFilter:{developerMetadataLookup:{metadataId,metadataKey,metadataValue}}}
          }))}});
        } catch(error) { report('RILASCIO',error); }
      }
    }
    const requests = rows.map(row => ({createDeveloperMetadata:{developerMetadata:{
      metadataKey:'ritmo-write', metadataValue:'v1:'+Date.now(), visibility:'PROJECT',
      location:{dimensionRange:{sheetId:this.messageSheetId, dimension:'ROWS', startIndex:row-1, endIndex:row}}
    }}}));
    await this.budget.take('write');
    const bind = await api.batchUpdate({spreadsheetId, requestBody:{requests}})
      .catch(error => { report('ASSOCIAZIONE', error); throw error; });
    const ids = (bind.data.replies || []).map(x => x.createDeveloperMetadata?.developerMetadata?.metadataId);
    if (ids.length !== rows.length || new Set(ids).size !== rows.length || ids.some(id => !Number.isSafeInteger(id) || id < 1)) {
      report('RIFERIMENTO_ASSENTE');
      throw Error('Riferimento riga non valido');
    }
    const filters = ids.map(metadataId => ({developerMetadataLookup:{metadataId}}));
    return { dataFilter:filters[0], filters, release: async () => {
      try {
        await this.budget.take('write');
        await api.batchUpdate({spreadsheetId, requestBody:{
          requests:filters.map(dataFilter => ({deleteDeveloperMetadata:{dataFilter}}))
        }});
      } catch (error) {
        report('RILASCIO', error);
        this.log?.warn?.('Riferimento temporaneo non rimosso dal foglio.');
      }
    }};
  }

  async #writeRow(row, matches, values, scope) {
    const api = this.api.spreadsheets;
    const spreadsheetId = this.id;
    const report = (stage, error) => {
      const http = error?.httpStatus ?? error?.response?.status ?? error?.code;
      this.log?.sheetWrite?.(stage, Number.isInteger(http) && http >= 400 && http < 600 ? http : 0);
    };
    // Reuse only the row reference, never its contents or the ID lookup.
    const binding = scope?.binding ?? await this.#bindRows([row], report);
    if (scope) scope.binding = binding;
    const { dataFilter } = binding;
    let stage = 'LETTURA';
    try {
      // Reserve the write slot before the final read. Do not retry a conditional
      // write after a long backoff against a now-stale row snapshot.
      await this.budget.take('write');
      const snapshot = await this.#retry(() => api.values.batchGetByDataFilter({spreadsheetId, requestBody:{
        dataFilters:[dataFilter], majorDimension:'ROWS', valueRenderOption:'UNFORMATTED_VALUE', dateTimeRenderOption:'SERIAL_NUMBER'
      }}), 'verifica riga');
      const current = snapshot.data.valueRanges?.[0]?.valueRange?.values?.[0];
      if (!current || !matches(current)) {
        report(current ? 'RIGA_CAMBIATA' : 'RIGA_ASSENTE');
        return false;
      }
      stage = 'SCRITTURA';
      // A filtered single-row write with null placeholders needs explicit ROWS even when the read succeeds without it.
      const written = await api.values.batchUpdateByDataFilter({spreadsheetId, requestBody:{
        valueInputOption:'RAW', data:[{dataFilter, majorDimension:'ROWS', values:[values]}]
      }});
      if (written.data.totalUpdatedRows === 1) return true;
      report('SCRITTURA_NON_CONFERMATA');
      return false;
    } catch (error) {
      report(stage, error);
      throw error;
    } finally {
      if (!scope) await binding.release();
    }
  }

  async setIds(items) {
    const matches = (item,v) => !String(v[5] ?? '').trim() && item.date === (v[0] ?? '')
      && item.to === String(v[1] ?? '') && item.text === String(v[2] ?? '')
      && String(v[3] ?? '').trim().toUpperCase() === String(item.status ?? '').trim().toUpperCase()
      && String(v[6] ?? '').trim() === (item.action || '') && samePoll(item,v[7]);
    if (items.length === 1) {
      const [item] = items;
      return this.#writeRow(item.row, v => matches(item,v), [null,null,null,null,null,item.id]);
    }
    const api = this.api.spreadsheets.values, spreadsheetId = this.id;
    for (let start=0; start<items.length; start+=100) {
      const group = items.slice(start,start+100);
      const binding = await this.#bindRows(group.map(item => item.row), stage => this.log?.sheetWrite?.(stage,0));
      try {
        await this.budget.take('write');
        const result = await this.#retry(() => api.batchGetByDataFilter({spreadsheetId, requestBody:{
          dataFilters:binding.filters, majorDimension:'ROWS', valueRenderOption:'UNFORMATTED_VALUE', dateTimeRenderOption:'SERIAL_NUMBER'
        }}), 'verifica righe manuali');
        // Results can arrive out of order. Never use a positional fallback.
        const byId = new Map();
        for (const range of result.data.valueRanges || []) {
          const id = range.dataFilters?.[0]?.developerMetadataLookup?.metadataId;
          if (!id || byId.has(id) || range.dataFilters.length !== 1 || range.valueRange?.values?.length !== 1)
            throw Error('Riferimenti righe ambigui');
          byId.set(id, range.valueRange.values[0]);
        }
        const data = binding.filters.map((dataFilter,i) => {
          const v = byId.get(dataFilter.developerMetadataLookup.metadataId);
          if (!v || !matches(group[i],v)) throw Object.assign(Error('Riga manuale cambiata'),{snapshotChanged:true});
          return {dataFilter, majorDimension:'ROWS', values:[[null,null,null,null,null,group[i].id]]};
        });
        const written = await api.batchUpdateByDataFilter({spreadsheetId,requestBody:{valueInputOption:'RAW',data}});
        if (written.data.totalUpdatedRows !== group.length) throw Error('Assegnazione ID non confermata');
      } finally { await binding.release(); }
    }
    return true;
  }

  /**
   * Aggiorna Stato e/o Esito della riga che ha quell'ID. Cerca la riga di nuovo ad ogni scrittura,
   * così non sbaglia anche se nel frattempo hai ordinato o inserito righe.
   * Restituisce false se l'ID non esiste più.
   */
  async update(id, { status, note, action }, expected, scope) {
    const t = this.cfg.tabs.messages;
    const res = await this.#retry(
      () => this.api.spreadsheets.values.get({ spreadsheetId: this.id, range: `${tabName(t)}!F2:F`, valueRenderOption: 'UNFORMATTED_VALUE' }),
      'ricerca riga',
    );
    const values = res.data.values || [];
    const hits = values.map((r, i) => String(r[0] ?? '').trim() === id ? i : -1).filter(i => i >= 0);
    if (hits.length > 1) throw new Error(`ID duplicato ${id}: nessuna scrittura consentita`);
    const idx = hits[0] ?? -1;
    if (idx < 0) { this.log?.sheetWrite?.('ID_ASSENTE', 0); return false; }
    if ([status,note,action].every(value => value === undefined)) return true;
    return this.#writeRow(idx + 2, v =>
      (status === undefined || !haltedStatus(v[3]))
      && String(v[5] ?? '').trim() === id && (!expected || (
      String(v[3] ?? '').trim().toUpperCase() === String(expected.status ?? '').trim().toUpperCase()
      && (expected.note === undefined || String(v[4] ?? '') === expected.note)
      && samePoll(expected,v[7])
      && (v[0] ?? '') === expected.date && String(v[1] ?? '') === expected.to
      && String(v[2] ?? '') === expected.text && String(v[6] ?? '').trim() === (expected.action || '')
    )),
      [null,null,null,status ?? null,note ?? null,null,action ?? null], scope?.id === id ? scope : undefined);
  }

  async request(options) { return (await this.authClient.getClient()).request(options); }

  async annotate(row, note, id) {
    return this.#writeRow(row, v => String(v[5] ?? '').trim() === id &&
      ['', 'DA INVIARE'].includes(String(v[3] ?? '').trim().toUpperCase()), [null,null,null,null,note]);
  }

  async #ensurePollColumn() {
    const t = this.cfg.tabs.messages;
    const response = await this.#retry(() => this.api.spreadsheets.values.get({ spreadsheetId: this.id, range: `${tabName(t)}!H1:H`, valueRenderOption: 'UNFORMATTED_VALUE' }), 'lettura intestazione');
    const values = response.data.values || [];
    const header = String(values[0]?.[0] ?? '');
    if ((header && header.trim().toLowerCase() !== 'sondaggio json') || (!header && values.slice(1).some(row => row.some(value => value !== '')))) {
      throw Object.assign(Error('La colonna H è occupata. Sposta gli appunti prima di programmare un sondaggio.'),{code:'POLL_COLUMN_OCCUPIED',notAppended:true});
    }
    if (!header) await this.#retry(() => this.api.spreadsheets.values.update({ spreadsheetId: this.id, range: `${tabName(t)}!H1`, valueInputOption: 'RAW', requestBody: { values: [['Sondaggio JSON']] } }), 'intestazione', 'write');
  }

  async #ensureMessageHeader() {
    const spreadsheetId=this.id, name=this.cfg.tabs.messages;
    const api=this.api.spreadsheets, range=tabName(name)+'!A1:H1';
    const result=await this.#retry(()=>api.values.get({spreadsheetId,range,valueRenderOption:'FORMULA'}),'verifica intestazione');
    const header=result.data.values?.[0] || [];
    if(header.some(cell=>String(cell??'').trim())){
      // Preserve custom titles. Refuse an apparent first message in place of a header.
      if(typeof header[0]==='number' || /^\d{1,4}[-/]/.test(String(header[0]??'')))
        throw Object.assign(Error('Controlla la prima riga di Messaggi'),{code:'HEADER_CONFLICT'});
      return;
    }
    const meta=await this.#retry(()=>api.get({spreadsheetId,fields:'sheets(properties(sheetId,title))'}),'scheda Messaggi');
    const sheetId=meta.data.sheets.find(s=>s.properties.title===name)?.properties.sheetId;
    if(!Number.isInteger(sheetId))throw Error('Scheda Messaggi assente');
    // Insert rather than overwrite if a concurrent editor filled row 1.
    await this.budget.take('write');
    await api.batchUpdate({spreadsheetId,requestBody:{requests:[
      {insertDimension:{range:{sheetId,dimension:'ROWS',startIndex:0,endIndex:1},inheritFromBefore:false}},
      {updateCells:{start:{sheetId,rowIndex:0,columnIndex:0},fields:'userEnteredValue',
        rows:[{values:HEADERS.messages.map(stringValue=>({userEnteredValue:{stringValue}}))}]}}
    ]}});
  }

  async appendMessage({ date, to, text, id, poll }) {
    // Validate before dispatch. A lost append response is never retried.
    let values;
    try {
      const safePoll = poll ? normalizePoll(poll) : null;
      if(this.cfg.guardHeader)await this.#ensureMessageHeader();
      if (safePoll) await this.#ensurePollColumn();
      values = safePoll ? [date,to,safePoll.name,'','',id,'',JSON.stringify(safePoll)]
        : [date,to,text,'','',id,id?.startsWith('file-') ? 'ALLEGATO:'+id : ''];
      await this.budget.take('write');
    } catch (error) {
      if (error.code==='POLL_COLUMN_OCCUPIED' || error.code==='HEADER_CONFLICT') throw Object.assign(error,{notAppended:true});
      throw Object.assign(new Error('Preparazione riga non riuscita', {cause:error}), {notAppended:true});
    }
    try {
      await this.api.spreadsheets.values.append({
        spreadsheetId:this.id, range:tabName(this.cfg.tabs.messages)+(this.cfg.guardHeader?(poll?'!A2:H':'!A2:G'):(poll?'!A:H':'!A:G')),
        valueInputOption:'RAW', insertDataOption:'INSERT_ROWS', requestBody:{values:[values]}
      });
    } catch (error) {
      // Only a local failure or a definitive API refusal permits another attempt.
      if ([400,401,403,404,429].includes(error.response?.status))
        throw Object.assign(new Error('Riga non registrata', {cause:error}), {notAppended:true});
      throw error;
    }
  }

  /** Riscrive la scheda "Gruppi" (nome, id) per comodità di consultazione. */
  async writeGroups(groups, stamp) {
    const range = tabName(this.cfg.tabs.groups)+'!A2:C';
    const api = this.api.spreadsheets.values;
    const spreadsheetId = this.id;
    const sorted = [...groups].sort((a,b)=>a.subject.localeCompare(b.subject,'it') || a.id.localeCompare(b.id));
    const {data} = await this.#retry(()=>api.get({spreadsheetId,range,valueRenderOption:'UNFORMATTED_VALUE'}),'lettura gruppi');
    const before = data.values || [];
    if (before.length===sorted.length && sorted.every((g,i)=>
      before[i][0]===g.subject && before[i][1]===g.id && before[i][2])) return false;

    // One replacement including any stale tail. Never clear first: a failing
    // request must not leave the operator with a transiently empty directory.
    const values=sorted.map(g=>[g.subject,g.id,stamp]);
    while (values.length<before.length) values.push(['','','']);
    await this.#retry(()=>api.update({spreadsheetId,range,valueInputOption:'RAW',
      requestBody:{values}}),'scrittura gruppi','write');
    return true;
  }
}
