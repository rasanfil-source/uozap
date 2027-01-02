import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Scheduler } from '../src/scheduler.js';
import { messageId } from '../src/message-id.js';
import { randomUUID } from 'node:crypto';
import { State } from '../src/state.js';
import { formatLocal, normalizePhone, parseSheetDate, splitRecipients } from '../src/util.js';

const TZ = 'Europe/Rome';
const T = (s) => parseSheetDate(s, TZ);
const silent = { info() {}, warn() {}, error() {} };

// ---------------------------------------------------------------- finti

class FakeSheet {
  constructor(rows = [], rubrica = {}) {
    this.rows = rows.map((r, i) => ({ row: i + 2, date: '', to: '', text: '', status: '', note: '', id: '', ...r }));
    this.rubrica = new Map(Object.entries(rubrica));
    this.failUpdates = false;
    this.claimFails = false;
    this.stealClaim = false; // simula un'altra istanza che riscrive la prenotazione
  }
  async get(id) {
    const r = this.rows.find((x) => x.id === id);
    return r ? { ...r } : null;
  }
  async readMessages() {
    return { rows: this.rows.map((r) => ({ ...r })) };
  }
  async readRubrica() {
    return this.rubrica;
  }
  async setIds(items) {
    for (const { row, id } of items) this.rows.find((r) => r.row === row).id = id;
  }
  async update(id, { status, note, action }) {
    if (this.claimFails && status === 'IN INVIO') throw new Error('rete assente');
    if (this.failUpdates && status !== undefined && status !== 'IN INVIO') throw new Error('rete assente');
    const r = this.rows.find((x) => x.id === id);
    if (!r) return false;
    if (status !== undefined) r.status = status;
    if (note !== undefined) r.note = note;
    if (action !== undefined) r.action = action;
    if (this.stealClaim && status === 'IN INVIO') r.note = 'in corso · altra1 · 9999999999999';
    return true;
  }
}

class FakeWA {
  constructor() {
    this.sent = [];
    this.ready = true;
    this.failFor = new Set();
    this.uncertainFor = new Set(); // jid per cui l'invio finisce con esito incerto (timeout dopo la richiesta)
    this.groups = [{ id: '1203@g.us', subject: 'Catechisti' }];
  }
  isReady() {
    return this.ready;
  }
  async waitReady() {
    return this.ready;
  }
  async lookupNumber(d) {
    return d.endsWith('000') ? null : `${d}@s.whatsapp.net`;
  }
  async findGroups(n) {
    return this.groups.filter((g) => g.subject.toLowerCase() === n.toLowerCase());
  }
  async sendText(jid, text) {
    if (this.failFor.has(jid)) throw Object.assign(new Error('rifiutato prima della richiesta'), { definitelyNotSent: true });
    if (this.uncertainFor.has(jid)) throw Object.assign(new Error('nessuna conferma da WhatsApp entro 60 s'), { uncertain: true });
    this.sent.push({ jid, text });
  }
  async sendPoll(jid, poll) { this.sent.push({ jid, poll }); }
}

function setup(rows, { rubrica, now = T('17/11/2026 10:00'), dryRun = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-test-'));
  const clock = { t: now };
  const sheet = new FakeSheet(rows, rubrica);
  const wa = new FakeWA();
  const state = new State(path.join(dir, 'state.json'), silent);
  const sleeps = [];
  const cfg = { timezone: TZ, maxLateMs: 120 * 60_000, delayMinMs: 3000, delayMaxMs: 8000, defaultCountryCode: '39', dryRun };
  const sched = new Scheduler({
    sheet, wa, state, cfg, log: silent,
    now: () => clock.t,
    sleep: async (ms) => { sleeps.push(ms); },
    rand: (a) => a,
  });
  return { sheet, wa, state, sched, clock, sleeps, dir, cfg };
}

test('sondaggio programmato invia due opzioni con selezione multipla', async () => {
  const poll = { name: 'Quale data preferisci?', values: ['Sabato', 'Domenica'], selectableCount: 2 };
  const { sheet, wa, sched } = setup([{ id: 'poll-one', date: '17/11/2026 10:00', to: 'Catechisti', text: poll.name, poll }]);
  await sched.tick();
  assert.equal(sheet.rows[0].status, 'INVIATO');
  assert.equal(wa.sent.length, 1);
  assert.deepEqual(wa.sent[0].poll, poll);
});

test('sondaggio con colonna H corrotta viene segnalato senza invio', async () => {
  const { sheet, wa, sched } = setup([{ id: 'poll-bad', date: '17/11/2026 10:00', to: 'Catechisti', text: 'Sondaggio', pollError: 'Dati del sondaggio non validi nella colonna H' }]);
  await sched.tick();
  assert.equal(wa.sent.length, 0);
  assert.match(sheet.rows[0].note, /sondaggio non validi/i);
});

// ----------------------------------------------------------------- util

test('righe create in prova restano simulate anche con un worker reale', async () => {
  const row = {date:'17/11/2026 10:00', to:'Catechisti', text:'Messaggio'};
  const testId = options => messageId(randomUUID(), {simulation:true,...options});
  const {sched,sheet,wa} = setup([{...row,id:testId()}, {...row,id:testId({file:true})},
    {...row,id:testId({poll:true}),poll:{name:'Domanda?',values:['A','B']}}]);
  await sched.tick();
  assert.deepEqual(sheet.rows.map(r=>r.status),Array(3).fill('SIMULATO'));
  assert.equal(wa.sent.length,0);
});

test('sondaggio con colonna H vuota resta correggibile senza inviare testo', async () => {
  const {sched,sheet,wa} = setup([{id:'poll-test',date:'17/11/2026 10:00',to:'Catechisti',text:'Domanda?'}]);
  await sched.tick();
  assert.match(sheet.rows[0].note,/colonna H/);
  assert.equal(wa.sent.length,0);
  sheet.rows[0].poll={name:'Domanda?',values:['A','B'],selectableCount:2};
  await sched.tick();
  assert.equal(wa.sent[0].poll.name,'Domanda?');
});

test('pausa dopo il primo invio, poi ripresa dal destinatario successivo', async () => {
  const {sched,sheet,wa,cfg} = setup([{id:'pausa',date:'17/11/2026 10:00',to:'1@g.us;2@g.us',text:'Ciao'}]);
  sched.guard.canContinue=async()=>wa.sent.length===0;
  await sched.tick();
  assert.deepEqual(wa.sent.map(v=>v.jid),['1@g.us']);
  sched.stopping=false;
  cfg.dryRun=true;
  await sched.tick();
  assert.equal(sheet.rows[0].status,'IN INVIO');
  cfg.dryRun=false;
  sched.guard.canContinue=async()=>true;
  await sched.tick();
  assert.deepEqual(wa.sent.map(v=>v.jid),['1@g.us','2@g.us']);
  assert.equal(sheet.rows[0].status,'INVIATO');
});

test('date: testo gg/mm/aaaa, ora legale e ora solare', () => {
  assert.equal(new Date(T('17/11/2026 10:00')).toISOString(), '2026-11-17T09:00:00.000Z'); // CET = UTC+1
  assert.equal(new Date(T('15/07/2026 10:00')).toISOString(), '2026-07-15T08:00:00.000Z'); // CEST = UTC+2
  assert.equal(new Date(T('2026-11-17 10:00')).toISOString(), '2026-11-17T09:00:00.000Z');
  assert.equal(T('31/02/2026 10:00'), null);
  assert.equal(T('17/11/2026'), null);
  assert.equal(T('boh'), null);
});

test('date: numero seriale di Google Fogli (46343.4166… = 17/11/2026 10:00)', () => {
  const serial = 46343 + 10 / 24;
  assert.equal(T(serial), T('17/11/2026 10:00'));
});

test('telefoni e destinatari', () => {
  assert.equal(normalizePhone('+39 333 123 4567'), '393331234567');
  assert.equal(normalizePhone('0039 333 1234567'), '393331234567');
  assert.equal(normalizePhone('333 1234567'), '393331234567');
  assert.equal(normalizePhone('+44 7700 900123'), '447700900123');
  assert.equal(normalizePhone('Catechisti'), null);
  assert.deepEqual(splitRecipients('Mario; Anna\nGruppo A;'), ['Mario', 'Anna', 'Gruppo A']);
});

// ------------------------------------------------------------ scheduler

test('invia ai gruppi e alle persone, poi non rimanda', async () => {
  const { sheet, wa, sched } = setup(
    [
      { date: '17/11/2026 09:00', to: 'Catechisti', text: 'Ciao a tutti' },
      { date: '17/11/2026 09:00', to: 'Mario', text: 'Ciao Mario' },
    ],
    { rubrica: { mario: '+39 333 1234567' } },
  );
  await sched.tick();
  assert.deepEqual(wa.sent.map((s) => s.jid), ['1203@g.us', '393331234567@s.whatsapp.net']);
  assert.ok(sheet.rows.every((r) => r.status === 'INVIATO' && r.id));
  await sched.tick();
  await sched.tick();
  assert.equal(wa.sent.length, 2);
});

test('non invia prima dell\'ora', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 18:30', to: 'Catechisti', text: 'Sera' }]);
  await sched.tick();
  assert.equal(wa.sent.length, 0);
  assert.equal(sheet.rows[0].status, '');
});

test('5-6 messaggi di fila allo stesso gruppo: ordine delle righe e pausa tra uno e l\'altro', async () => {
  const rows = ['uno', 'due', 'tre', 'quattro', 'cinque'].map((t) => ({ date: '17/11/2026 09:00', to: 'Catechisti', text: t }));
  const { wa, sleeps, sched } = setup(rows);
  await sched.tick();
  assert.deepEqual(wa.sent.map((s) => s.text), ['uno', 'due', 'tre', 'quattro', 'cinque']);
  assert.equal(sleeps.length, 4); // pausa casuale dopo ogni messaggio tranne l'ultimo
  assert.ok(sleeps.every((ms) => ms >= 3000 && ms <= 8000));
});

test('messaggio in forte ritardo (programma spento) = SCADUTO, non parte', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 05:00', to: 'Catechisti', text: 'Vecchio' }]);
  await sched.tick();
  assert.equal(wa.sent.length, 0);
  assert.equal(sheet.rows[0].status, 'SCADUTO');
});

test('piccolo ritardo (entro 2 ore) parte lo stesso', async () => {
  const { wa, sched } = setup([{ date: '17/11/2026 08:30', to: 'Catechisti', text: 'Ritardo lieve' }]);
  await sched.tick();
  assert.equal(wa.sent.length, 1);
});

test('più destinatari: invio parziale, poi il nuovo tentativo manda solo ai mancanti', async () => {
  const { wa, sheet, sched } = setup(
    [{ date: '17/11/2026 09:00', to: 'Mario; Anna', text: 'Avviso' }],
    { rubrica: { mario: '+39 333 1234567', anna: '+39 334 7654321' } },
  );
  wa.failFor.add('393347654321@s.whatsapp.net');
  await sched.tick();
  assert.equal(sheet.rows[0].status, 'PARZIALE');
  assert.equal(wa.sent.length, 1);

  wa.failFor.clear();
  sheet.rows[0].status = 'DA INVIARE'; // l'utente riprova
  await sched.tick();
  assert.deepEqual(wa.sent.map((s) => s.jid), ['393331234567@s.whatsapp.net', '393347654321@s.whatsapp.net']);
  assert.equal(sheet.rows[0].status, 'INVIATO');
});

test('già inviato + stato rimesso a DA INVIARE per sbaglio: nessun doppio invio', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 09:00', to: 'Catechisti', text: 'Una volta sola' }]);
  await sched.tick();
  sheet.rows[0].status = 'DA INVIARE';
  await sched.tick();
  assert.equal(wa.sent.length, 1);
  assert.equal(sheet.rows[0].status, 'INVIATO');
});

test('riavvio dopo un guasto a metà invio: DA VERIFICARE, mai doppio invio', async () => {
  const { wa, sheet, sched, state } = setup([{ date: '17/11/2026 09:00', to: 'Catechisti', text: 'Test', id: 'abc12345', status: 'IN INVIO' }]);
  state.set('abc12345', { sent: {}, claimedAt: 1 });
  await sched.tick();
  assert.equal(wa.sent.length, 0);
  assert.equal(sheet.rows[0].status, 'DA VERIFICARE');
});

test('inviato ma foglio non aggiornabile: al giro dopo lo stato viene sistemato, senza rinvio', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 09:00', to: 'Catechisti', text: 'Test' }]);
  sheet.failUpdates = true;
  await sched.tick();
  assert.equal(wa.sent.length, 1);
  assert.equal(sheet.rows[0].status, 'IN INVIO');
  sheet.failUpdates = false;
  await sched.tick();
  assert.equal(wa.sent.length, 1);
  assert.equal(sheet.rows[0].status, 'INVIATO');
});

test('se non riesce a prenotare la riga nel foglio, non invia', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 09:00', to: 'Catechisti', text: 'Test' }]);
  sheet.claimFails = true;
  await sched.tick();
  assert.equal(wa.sent.length, 0);
  sheet.claimFails = false;
  await sched.tick();
  assert.equal(wa.sent.length, 1);
});

test('riga incompleta o con data errata: solo un avviso nella colonna Esito, stato intatto', async () => {
  const { wa, sheet, sched } = setup([
    { date: '17/11/2026 09:00', to: 'Catechisti', text: '' },
    { date: 'domani', to: 'Catechisti', text: 'Ciao' },
    { date: '', to: '', text: '' },
  ]);
  await sched.tick();
  assert.equal(wa.sent.length, 0);
  assert.match(sheet.rows[0].note, /^⚠ manca il testo/);
  assert.match(sheet.rows[1].note, /^⚠ data\/ora non valida/);
  assert.ok(sheet.rows.every((r) => r.status === ''));
  assert.equal(sheet.rows[2].id, ''); // la riga vuota non riceve ID

  sheet.rows[0].text = 'Ora c\'è'; // completata: l'avviso sparisce e parte
  await sched.tick();
  assert.equal(wa.sent.length, 1);
  assert.equal(sheet.rows[0].status, 'INVIATO');
});

test('destinatario sconosciuto o numero non su WhatsApp: ERRORE con spiegazione', async () => {
  const { wa, sheet, sched } = setup([
    { date: '17/11/2026 09:00', to: 'Sconosciuto', text: 'x' },
    { date: '17/11/2026 09:00', to: '+39 333 1000000', text: 'y' },
  ]);
  await sched.tick();
  assert.equal(wa.sent.length, 0);
  assert.equal(sheet.rows[0].status, 'ERRORE');
  assert.match(sheet.rows[0].note, /non trovato/);
  assert.equal(sheet.rows[1].status, 'ERRORE');
  assert.match(sheet.rows[1].note, /non risulta su WhatsApp/);
});

test('WhatsApp non collegato: assegna ID ma non tenta invii e riprova dopo', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 09:00', to: 'Catechisti', text: 'Test' }]);
  wa.ready = false;
  await sched.tick();
  assert.equal(sheet.rows[0].status, '');
  assert.ok(sheet.rows[0].id);
  wa.ready = true;
  await sched.tick();
  assert.equal(wa.sent.length, 1);
});

test('ID duplicati (riga copiata): nessun invio finché non si cancella ID nella copia', async () => {
  const { wa, sheet, sched } = setup([
    { date: '17/11/2026 09:00', to: 'Catechisti', text: 'Copia', id: 'dup00001' },
    { date: '17/11/2026 09:00', to: 'Catechisti', text: 'Copia', id: 'dup00001' },
  ]);
  await sched.tick();
  assert.equal(wa.sent.length, 0);
  sheet.rows[1].id = '';
  await sched.tick();
  assert.notEqual(sheet.rows[0].id, sheet.rows[1].id);
  assert.equal(wa.sent.length, 2);
});

test('orario inviato nell\'esito e formattazione locale', () => {
  assert.equal(formatLocal(T('17/11/2026 10:05'), TZ), '17/11/2026 10:05:00');
});

// ======================= correzioni dalla revisione =======================

const MARIO = { mario: '+39 333 1234567', anna: '+39 334 7654321', luca: '+39 335 1112223' };

test('esito INCERTO (timeout dopo la richiesta): DA VERIFICARE, mai ERRORE, mai rinvio automatico', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 09:00', to: 'Mario; Anna; Luca', text: 'Avviso' }], { rubrica: MARIO });
  wa.uncertainFor.add('393347654321@s.whatsapp.net'); // Anna: timeout
  await sched.tick();
  assert.deepEqual(wa.sent.map((s) => s.jid), ['393331234567@s.whatsapp.net']); // Luca NON tentato dopo l'incerto
  assert.equal(sheet.rows[0].status, 'DA VERIFICARE');
  assert.match(sheet.rows[0].note, /ESITO INCERTO per: anna/i);
  assert.match(sheet.rows[0].note, /controlla su WhatsApp/i);
  await sched.tick();
  await sched.tick();
  assert.equal(wa.sent.length, 1); // nessun rinvio da solo

  // l'utente verifica: NON è arrivato -> DA INVIARE -> parte solo ad Anna e Luca, non a Mario
  wa.uncertainFor.clear();
  sheet.rows[0].action = `NON RICEVUTO ${sched.state.get(sheet.rows[0].id).decisionCode}`;
  await sched.tick();
  assert.deepEqual(wa.sent.map((s) => s.jid), [
    '393331234567@s.whatsapp.net',
    '393347654321@s.whatsapp.net',
    '393351112223@s.whatsapp.net',
  ]);
  assert.equal(sheet.rows[0].status, 'INVIATO');
});

test('errore CERTO (numero rifiutato prima dell\'invio) resta ERRORE e si può riprovare', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 09:00', to: 'Mario', text: 'x' }], { rubrica: MARIO });
  wa.failFor.add('393331234567@s.whatsapp.net');
  await sched.tick();
  assert.equal(sheet.rows[0].status, 'ERRORE');
  assert.match(sheet.rows[0].note, /Per riprovare metti DA INVIARE/);
});

test('programma morto mentre un invio era in volo: al riavvio DA VERIFICARE e nomina il destinatario in volo', async () => {
  const { wa, sheet, sched, state } = setup([
    { date: '17/11/2026 09:00', to: 'Catechisti', text: 'Test', id: 'volo0001', status: 'IN INVIO', note: 'in corso · vecchia · 1' },
  ]);
  state.set('volo0001', { sent: {}, inflight: 'Catechisti', claimedAt: 1 });
  await sched.tick();
  assert.equal(wa.sent.length, 0);
  assert.equal(sheet.rows[0].status, 'DA VERIFICARE');
  assert.match(sheet.rows[0].note, /INCERTO per: Catechisti/);
});

test('DRY_RUN rimane simulato anche con registro separato. Per inviare serve una riga nuova', async () => {
  const prova = setup([{ date: '17/11/2026 09:00', to: 'Catechisti', text: 'Prova' }], { dryRun: true });
  await prova.sched.tick();
  assert.equal(prova.sheet.rows[0].status, 'SIMULATO');
  assert.match(prova.sheet.rows[0].note, /PROVA/);

  // si passa alla modalità reale: stesso foglio, registro NUOVO (file diverso), l'utente rimette DA INVIARE
  const reale = setup([], {});
  reale.sheet.rows = prova.sheet.rows;
  reale.sheet.rows[0].status = 'DA INVIARE';
  await reale.sched.tick();
  assert.equal(reale.wa.sent.length, 0);
  assert.equal(reale.sheet.rows[0].status, 'SIMULATO');
  reale.sheet.rows.push({...reale.sheet.rows[0], row:3, id:'', status:'', note:''});
  await reale.sched.tick();
  assert.equal(reale.wa.sent.length, 1);
  assert.equal(reale.sheet.rows[1].status, 'INVIATO');
});

test('lo stesso destinatario scritto in due modi (nome e numero) riceve UN solo messaggio', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 09:00', to: 'Mario; +39 333 1234567; 3331234567', text: 'Una volta' }], { rubrica: MARIO });
  await sched.tick();
  assert.equal(wa.sent.length, 1);
  assert.equal(sheet.rows[0].status, 'INVIATO');
});

test('prenotazione contesa da un\'altra istanza: non invia', async () => {
  const { wa, sheet, sched } = setup([{ date: '17/11/2026 09:00', to: 'Catechisti', text: 'Test' }]);
  sheet.stealClaim = true;
  await sched.tick();
  assert.equal(wa.sent.length, 0);
});

test('prenotazioni senza registro: recupero prudente anche con timestamp futuro, dopo acquisizione esclusiva', async () => {
  const live = `in corso · altra1 · ${T('17/11/2026 10:00') + 5000}`; // dopo il nostro avvio
  const dead = `in corso · vecchia · ${T('17/11/2026 10:00') - 5000}`; // prima del nostro avvio
  const { sheet, sched } = setup([
    { date: '17/11/2026 09:00', to: 'Catechisti', text: 'A', id: 'live0001', status: 'IN INVIO', note: live },
    { date: '17/11/2026 09:00', to: 'Catechisti', text: 'B', id: 'dead0001', status: 'IN INVIO', note: dead },
  ]);
  await sched.tick();
  assert.equal(sheet.rows[0].status, 'DA VERIFICARE');
  assert.equal(sheet.rows[1].status, 'DA VERIFICARE');
});

// ------------------------------------------------------- lock e config

import { acquireLock } from '../src/lock.js';
import { loadConfig } from '../src/config.js';

test('lock del sistema operativo: seconda copia bloccata, rilascio senza cancellare file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-lock-'));
  const file = path.join(dir, 'worker-lock.sqlite');
  const release = acquireLock(file);
  assert.throws(() => acquireLock(file), /già in esecuzione/);
  release();
  assert.equal(fs.existsSync(file), true);
  const again = acquireLock(file);
  assert.throws(() => acquireLock(file), /già in esecuzione/);
  again();
});

test('config: senza DRY_RUN esplicito=false il programma NON invia', () => {
  assert.equal(loadConfig({}).dryRun, true);
  assert.equal(loadConfig({ DRY_RUN: '' }).dryRun, true);
  assert.equal(loadConfig({ DRY_RUN: 'true' }).dryRun, true);
  assert.equal(loadConfig({ DRY_RUN: 'false' }).dryRun, false);
});

test('cloud: errore di prenotazione segnalato e recupero senza duplicati', async () => {
  const { wa, sheet, sched, cfg } = setup([{ date: '17/11/2026 09:00', to: 'Catechisti', text: 'Test' }]);
  cfg.reportClaimFailures = true;
  sheet.claimFails = true;
  await assert.rejects(sched.tick(), { code: 'SHEET_CLAIM' });
  assert.equal(wa.sent.length, 0);
  sheet.claimFails = false;
  await sched.tick();
  await sched.tick();
  assert.equal(wa.sent.length, 1);
});

test('cloud: tentativi solo per i destinatari certamente non raggiunti',async()=>{
  const {cfg,wa,sched,sheet}=setup([{id:'ok',date:'17/11/2026 09:00',to:'Catechisti;123@g.us',text:'Ciao'},
    {id:'isolato',date:'17/11/2026 09:00',to:'Catechisti',text:'Altro'}]);
  cfg.eligible=r=>r.id==='ok';
  wa.failFor.add('123@g.us');
  await sched.tick();
  assert.equal(sheet.rows[0].status,'DA INVIARE');
  wa.failFor.clear();
  await sched.tick();
  assert.deepEqual(wa.sent.map(x=>x.jid),['1203@g.us','123@g.us']);
  assert.equal(sheet.rows[1].status,'');
});
test('cloud: un esito incerto non viene ritentato',async()=>{
  const {cfg,wa,sched,sheet}=setup([{id:'x',date:'17/11/2026 09:00',to:'Catechisti',text:'Ciao'}]);
  cfg.eligible=()=>true;
  wa.uncertainFor.add('1203@g.us');
  await sched.tick();wa.uncertainFor.clear();await sched.tick();
  assert.equal(sheet.rows[0].status,'DA VERIFICARE');assert.equal(wa.sent.length,0);
});

for (const mode of ['false', 'throw']) {
  test('cloud: scadenza con scrittura non riuscita (' + mode + ') è segnalata e recuperata', async () => {
    const { wa, sheet, sched, cfg, state } = setup([{ id:'vecchio', date:'17/11/2026 05:00', to:'Catechisti', text:'Test' }]);
    cfg.reportClaimFailures = true;
    const update = sheet.update.bind(sheet);
    sheet.update = async () => { if (mode === 'throw') throw Error('rete'); return false; };
    await assert.rejects(sched.tick(), { code:'SHEET_RESULT' });
    assert.equal((await state.get('vecchio')).finalStatus, 'SCADUTO');
    assert.equal(sheet.rows[0].status, '');
    sheet.update = update;
    await sched.tick();
    assert.equal(sheet.rows[0].status, 'SCADUTO');
    assert.equal(wa.sent.length, 0);
  });
}
test('cloud: esito non scritto dopo invio, ripristina senza reinviare', async () => {
  const { wa, sheet, sched, cfg } = setup([{ date:'17/11/2026 09:00', to:'Catechisti', text:'Test' }]);
  cfg.reportClaimFailures = true;
  sheet.failUpdates = true;
  await assert.rejects(sched.tick(), { code:'SHEET_RESULT' });
  assert.equal(sheet.rows[0].status, 'IN INVIO');
  sheet.failUpdates = false;
  await sched.tick();
  assert.equal(sheet.rows[0].status, 'INVIATO');
  assert.equal(wa.sent.length, 1);
});

test('annullamento durante la pausa non viene annullato dalla ripresa automatica',async()=>{
  const {sched,sheet,wa}=setup([{id:'pausa-cancel',date:'17/11/2026 10:00',to:'1@g.us;2@g.us',text:'Ciao'}]);
  sched.guard.canContinue=async()=>!wa.sent.length;
  await sched.tick();
  sheet.rows[0].status='ANNULLATO';
  sched.stopping=false;
  sched.guard.canContinue=async()=>true;
  await sched.tick();
  assert.equal(sheet.rows[0].status,'ANNULLATO');
  assert.equal(wa.sent.length,1);
});

test('la pausa tecnica non sposta la scadenza originale',async()=>{
  const {sched,sheet,wa,clock}=setup([{id:'pausa-late',date:'17/11/2026 08:01',to:'1@g.us;2@g.us',text:'Ciao'}]);
  sched.guard.canContinue=async()=>!wa.sent.length;
  await sched.tick();
  sched.stopping=false;
  clock.t+=2*60_000;
  sched.guard.canContinue=async()=>true;
  await sched.tick();
  assert.equal(sheet.rows[0].status,'SCADUTO');
  assert.equal(wa.sent.length,1);
  assert.match(sheet.rows[0].note,/1@g.us/);
});

test('modifica durante il ripristino non viene sovrascritta né inviata',async()=>{
  const {sched,sheet,wa}=setup([{id:'race',date:'17/11/2026 10:00',to:'1@g.us',text:'Ciao'}]);
  sched.guard.canContinue=async()=>false;
  await sched.tick();
  sched.stopping=false;
  sched.guard.canContinue=async()=>true;
  const update=sheet.update.bind(sheet);
  sheet.update=async(id,patch,expected)=>{
    if(patch.status==='DA INVIARE'){
      sheet.rows[0].status='ANNULLATO';
      if(expected?.status==='IN INVIO')return false;
    }
    return update(id,patch);
  };
  await sched.tick();
  assert.equal(sheet.rows[0].status,'ANNULLATO');
  assert.equal(wa.sent.length,0);
});

test('un contatto chiamato Me stesso non può deviare un invio personale cloud',async()=>{
  const {sched,wa}=setup([{id:'self',date:'17/11/2026 10:00',to:'Me stesso',text:'Test'}],{rubrica:{'me stesso':'esterno@g.us'}});
  wa.selfJid=async()=>'personale@s.whatsapp.net';
  await sched.tick();
  assert.deepEqual(wa.sent.map(x=>x.jid),['personale@s.whatsapp.net']);
});

test('un indirizzo internazionale con prefisso nullo viene rifiutato',()=>{
  assert.equal(normalizePhone('+000000000'),null);
  assert.equal(normalizePhone('00012345678'),null);
  assert.equal(normalizePhone('0612345678'),'390612345678');
});

const manual = {date:'17/11/2026 10:00', to:'Catechisti', text:'Test', id:'manual'};
test('riga futura digitata in prova, poi motore reale prima della scadenza', async()=>{
  const {sched,sheet,clock}=setup([{...manual,id:'',date:'17/11/2026 11:00'}],{dryRun:true});
  await sched.tick();
  assert.match(sheet.rows[0].id,/-sim$/);
  const real=setup(sheet.rows,{now:clock.t+3600000});
  await real.sched.tick();
  assert.equal(real.sheet.rows[0].status,'SIMULATO');
  assert.equal(real.wa.sent.length,0);
});
test('annullamento dopo una decisione o durante la prenotazione',async()=>{
  for(const status of ['ANNULLATO','SOSPESO','CANCELLATO','ELIMINATO']){
    const {state,sched,sheet,wa}=setup([{...manual,status,action:'NON RICEVUTO 1234abcd'}]);
    state.set('manual',{finalStatus:'DA VERIFICARE',inflight:'Catechisti',inflightJid:'1203@g.us',decisionCode:'1234abcd'});
    await sched.tick();
    assert.equal(sheet.rows[0].status,status);
    assert.equal(state.get('manual').inflight,'Catechisti');
    assert.equal(wa.sent.length,0);
    const active=setup([manual]);
    active.wa.waitReady=async()=>{active.sheet.rows[0].status=status;return true};
    await active.sched.tick();
    assert.equal(active.wa.sent.length,0);
    assert.equal(active.sheet.rows[0].status,status);
  }
});
test('numero esplicito prioritario, domanda diversa in H non spedita',async()=>{
  const to='+393331234567';
  const {sched,sheet,wa}=setup([{...manual,to},{...manual,id:'poll-other',poll:{name:'Altra?',values:['Si','No']}}],
    {rubrica:{[to]:'+393339876543'}});
  await sched.tick();
  assert.deepEqual(wa.sent,[{jid:'393331234567@s.whatsapp.net',text:'Test'}]);
  assert.match(sheet.rows[1].note,/sondaggio incoerente/);
});
test('arresto prima del trasporto, ripresa solo a token e contenuto invariati',async()=>{
  for(const stage of ['read','release','changed','token']){
    const {sched,sheet,wa}=setup([manual]);
    const get=sheet.get.bind(sheet), update=sheet.update.bind(sheet);
    sheet.get=async id=>{
      if(stage==='read' && sheet.rows[0].status==='IN INVIO')throw Error('offline');
      return get(id);
    };
    sheet.update=async(...args)=>{
      const result=await update(...args);
      if(stage!=='read')throw Error('rilascio');
      return result;
    };
    await sched.tick();
    assert.equal(sheet.rows[0].status,'IN INVIO');
    assert.equal(wa.sent.length,0);
    sheet.get=get;sheet.update=update;
    if(stage==='changed')sheet.rows[0].text='Modificato';
    if(stage==='token')sheet.rows[0].note='Altra prenotazione';
    await sched.tick();await sched.tick();
    const safe=['read','release'].includes(stage);
    assert.equal(wa.sent.length,safe?1:0);
    assert.equal(sheet.rows[0].status,safe?'INVIATO':'BLOCCATO');
  }
});
test('timeout ricerca prima della richiesta recuperabile, timeout di invio incerto',async()=>{
  for(const lookup of [true,false]){
    const {sched,sheet,wa,cfg}=setup([{...manual,to:'+393331234567'}]);
    cfg.eligible=()=>true;
    let attempts=0;
    const fn=lookup?'lookupNumber':'sendText',original=wa[fn].bind(wa);
    wa[fn]=async(...args)=>{if(!attempts++)throw Error('Timed Out');return original(...args)};
    await sched.tick();
    assert.equal(sheet.rows[0].status,lookup?'DA INVIARE':'DA VERIFICARE');
    await sched.tick();
    assert.equal(attempts,lookup?2:1);
    assert.equal(wa.sent.length,lookup?1:0);
  }
});
test('due ID uguali rimangono esclusi senza annotazioni ripetute',async()=>{
  const {sched,sheet,wa}=setup([manual,manual]);
  let writes=0;
  sheet.annotate=async(row,note)=>{writes++;sheet.rows[row-2].note=note};
  await sched.tick();await sched.tick();
  assert.equal(writes,2);
  assert.equal(wa.sent.length,0);
});

test('limite cloud con numero errato: completa i validi una sola volta',async()=>{
  const {sched,sheet,wa,cfg}=setup([{...manual,to:'+393331110000; +393331110001; +393331110002'}]);
  cfg.continueAfterTimeBudget=true;
  const send=wa.sendText.bind(wa);
  wa.sendText=async(...args)=>{await send(...args);sched.stopping=true};
  await sched.tick();
  sched.stopping=false;
  wa.sendText=send;
  await sched.tick();
  assert.equal(sheet.rows[0].status,'PARZIALE');
  assert.deepEqual(wa.sent.map(x=>x.jid),['393331110001@s.whatsapp.net','393331110002@s.whatsapp.net']);
});

for(const recorded of [false,true])test('riavvio dopo trasporto, successo registrato='+recorded,async()=>{
  const {sched,sheet,wa,state,clock,cfg,dir}=setup([{...manual,to:'Catechisti; +393331110002'}]);
  const save=state.set.bind(state);
  state.set=(id,p)=>{
    if(!p.sent?.Catechisti)return save(id,p);
    if(recorded)save(id,p);
    throw Error('arresto');
  };
  await assert.rejects(sched.tick(),/arresto/);
  const restarted=new Scheduler({sheet,wa,cfg,state:new State(path.join(dir,'state.json'),silent),log:silent,now:()=>clock.t});
  await restarted.tick();
  await restarted.tick();
  assert.equal(sheet.rows[0].status,recorded?'INVIATO':'DA VERIFICARE');
  assert.deepEqual(wa.sent.map(x=>x.jid),recorded?['1203@g.us','393331110002@s.whatsapp.net']:['1203@g.us']);
});

test('errore locale di scrittura e ID duplicato preservano storico e riga sana',async()=>{
  const {sched,sheet,wa}=setup([{...manual,status:'INVIATO',note:'storico'},manual,{...manual,id:'bad',text:''},{...manual,id:'ok'}]);
  sheet.annotate=async(row,note)=>{sheet.rows[row-2].note=note};
  const update=sheet.update.bind(sheet);
  sheet.update=async(id,p)=>{if(id==='bad')throw Error('protetta');return update(id,p)};
  await sched.tick();
  assert.equal(sheet.rows[0].note,'storico');
  assert.equal(wa.sent.length,1);
  assert.equal(sheet.rows[3].status,'INVIATO');
});

test('copia senza ID con riferimento allegato non parte come testo',async()=>{
  const {sched,sheet,wa}=setup([{...manual,id:'',action:'ALLEGATO:file-originale'}]);
  await sched.tick();
  assert.match(sheet.rows[0].note,/allegato/);
  assert.equal(wa.sent.length,0);
});

test('timeout ricerca locale recuperato senza intervento',async()=>{
  const {sched,wa}=setup([{...manual,to:'+393331110002'}]);
  const lookup=wa.lookupNumber.bind(wa);
  wa.lookupNumber=async()=>{throw Error('Timed Out')};
  await sched.tick();
  wa.lookupNumber=lookup;
  await sched.tick();
  assert.equal(wa.sent.length,1);
});

for (const mode of ['completo','parziale','simulato','modificato','incerto']) {
  test('riavvio oltre scadenza con registro ' + mode, async () => {
    const dryRun = mode === 'simulato';
    const to = mode === 'parziale' ? 'Catechisti; +393331110002' : 'Catechisti';
    const {sched,sheet,wa,state,clock,cfg,dir}=setup([{...manual,to}],{dryRun});
    const save=state.set.bind(state);
    state.set=(id,p)=>{
      if (!p.sent?.Catechisti) return save(id,p);
      if (mode !== 'incerto') save(id,p);
      throw Error('arresto dopo il trasporto');
    };
    await assert.rejects(sched.tick(),/arresto dopo il trasporto/);
    if (mode === 'modificato') sheet.rows[0].text='testo diverso';
    clock.t+=4*3600_000;
    wa.ready=false;
    const restart=new Scheduler({sheet,wa,cfg,state:new State(path.join(dir,'state.json'),silent),log:silent,now:()=>clock.t});
    await restart.tick();
    await restart.tick();
    assert.equal(sheet.rows[0].status, {completo:'INVIATO',parziale:'SCADUTO',simulato:'SIMULATO',modificato:'BLOCCATO',incerto:'DA VERIFICARE'}[mode]);
    assert.equal(wa.sent.length,1);
  });
}

test('pausa prima o dopo il checkpoint, poi annullamento senza invio',async()=>{
  for(const stop of [1,2]){
    const {sched,sheet,wa,state}=setup([{...manual,to:'1@g.us'}]);
    let calls=0;
    sched.guard.canContinue=async()=>++calls<stop;
    await sched.tick();
    const row=sheet.rows[0], stored=await state.get(row.id);
    assert.equal(stored.reservation.token,row.note);
    assert.equal(stored.inflight,null);
    row.status='ANNULLATO';
    sched.stopping=false;
    await sched.tick();
    assert.match(row.note,/interrotta/);
    assert.equal(wa.sent.length,0);
  }
});
test('arresto locale riprende i soli mancanti',async()=>{
  const {sched,sheet,wa}=setup([{...manual,to:'1@g.us;2@g.us'}]);
  const send=wa.sendText.bind(wa);
  wa.sendText=async(...args)=>{await send(...args);sched.stopping=true};
  await sched.tick();
  sched.stopping=false;
  wa.sendText=send;
  await sched.tick();
  assert.deepEqual(wa.sent.map(x=>x.jid),['1@g.us','2@g.us']);
  assert.equal(sheet.rows[0].status,'INVIATO');
});
test('collaudo ritirato escluso anche in locale, date e numeri ambigui',async()=>{
  const {sched,wa}=setup([{...manual,id:'ritmo-collaudo-reale-01',to:'1@g.us'}]);
  await sched.tick();
  assert.equal(wa.sent.length,0);
  assert.equal(T('15/02/202 10:30'),null);
  assert.equal(normalizePhone(39091123456),null);
  assert.equal(normalizePhone('+39091123456'),'39091123456');
});

test('40 righe senza ID usano un lotto, con isolamento solo su modifica certa',async()=>{
  for(const scenario of ['ok','changed','unknown']){
    const {sched,sheet,wa}=setup(Array.from({length:40},(_,i)=>({...manual,id:'',date:'17/11/2027 10:00',text:String(i)})));
    const sizes=[],set=sheet.setIds.bind(sheet);
    sheet.setIds=async items=>{
      sizes.push(items.length);
      if(items.length>1 && scenario!=='ok')throw Object.assign(Error('batch'),{snapshotChanged:scenario==='changed'});
      if(scenario==='changed' && items[0].row===2)return false;
      return set(items);
    };
    if(scenario==='unknown')await assert.rejects(sched.tick(),/batch/);
    else await sched.tick();
    assert.deepEqual(sizes,scenario==='changed'?[40,...Array(40).fill(1)]:[40]);
    assert.equal(sheet.rows.filter(r=>r.id).length,scenario==='unknown'?0:scenario==='ok'?40:39);
    assert.equal(wa.sent.length,0);
  }
});

test('Rubrica assente: proseguono i numeri internazionali e gli ID espliciti',async()=>{
  const {sched,sheet,wa}=setup([{...manual,to:'Anna; +393331234567'},{...manual,id:'y',to:'2@g.us'}]);
  const read=sheet.readRubrica.bind(sheet);
  sheet.readRubrica=async()=>{throw Error('scheda assente')};
  await sched.tick();
  assert.equal(sheet.rows[0].status,'DA INVIARE');
  assert.equal(sheet.rows[1].status,'INVIATO');
  sheet.rubrica.set('anna','1@g.us');
  sheet.readRubrica=read;
  await sched.tick();
  assert.deepEqual(wa.sent.map(x=>x.jid),['393331234567@s.whatsapp.net','2@g.us','1@g.us']);
});
test('un alias numerico non può deviare il messaggio verso un altro numero',async()=>{
  const {sched,wa,sheet}=setup([{...manual,to:'3331234567'}],{rubrica:{3331234567:'+393447654321'}});
  await sched.tick();
  assert.equal(wa.sent.length,0);
  assert.match(sheet.rows[0].note,/ambiguo/);
});
test('ultima conferma manuale chiude anche offline e oltre la scadenza',async()=>{
  const {sched,wa,sheet,state,clock}=setup([{...manual,to:'1@g.us'}]);
  wa.uncertainFor.add('1@g.us');
  await sched.tick();
  sheet.rows[0].action='RICEVUTO '+state.get(manual.id).decisionCode;
  wa.ready=false;
  clock.t+=86400000;
  await sched.tick();await sched.tick();
  assert.equal(sheet.rows[0].status,'INVIATO');
  assert.equal(sheet.rows[0].action,'');
  assert.equal(wa.sent.length,0);
  assert.equal(state.get(manual.id).finalStatus,'INVIATO');
});

test('diagnosi per posizione senza testo, numeri o eccezioni grezze, riprova solo il mancante',async()=>{
  const {sched,sheet,wa,state,cfg}=setup([{id:'msg-retry',date:'17/11/2026 10:00',to:'1@g.us;Riservato',text:'segreto'}]);
  cfg.eligible=()=>true;
  const reports=[];sched.log={...silent,retry:counts=>reports.push(counts)};
  wa.findGroups=async()=>{throw Object.assign(Error('segreto 123456'),{code:'ETIMEDOUT'})};
  await sched.tick();
  const r=sheet.rows[0];
  assert.equal(r.status,'DA INVIARE');assert.match(r.note,/2.*tempo/i);
  assert.equal(state.get(r.id).finalNote,r.note);
  assert.ok(reports.length);assert.doesNotMatch(JSON.stringify([reports,r.note]),/segreto|123456|Riservato|1@g.us/);
  wa.findGroups=async()=>[{id:'2@g.us'}];await sched.tick();
  assert.deepEqual(wa.sent.map(x=>x.jid),['1@g.us','2@g.us']);
  assert.equal(r.status,'INVIATO');
});

for(const minutes of [29,181])test('riapertura dopo '+minutes+' minuti conserva ora ed esito originali anche offline',async()=>{
  const {sched,sheet,wa,cfg,clock,state}=setup([{...manual,id:'history',date:'17/11/2026 10:00',to:'1@g.us;2@g.us'}]);
  cfg.maxLateMs=180*60000;cfg.eligible=()=>true;
  await sched.tick();
  const r=sheet.rows[0], note=r.note, stored=state.get(r.id);
  assert.equal(r.status,'INVIATO');
  r.status='DA INVIARE';r.note='';clock.t+=minutes*60000;wa.ready=false;
  await sched.tick();
  assert.equal(r.status,'INVIATO');assert.equal(r.note,note);assert.equal(wa.sent.length,2);
  assert.deepEqual(state.get(r.id),stored);
  r.status='DA INVIARE';r.text+=' cambiato';wa.ready=true;
  await sched.tick();assert.equal(r.status,'BLOCCATO');assert.equal(wa.sent.length,2);
  assert.equal(state.get(r.id).finalNote,note);
});
for(const partial of [false,true])test('modifica dopo errore di ricerca, invio parziale '+partial,async()=>{
  const {sched,sheet,wa,cfg}=setup([{...manual,id:'correzione',to:partial?'1@g.us;Gruppo':'Gruppo'}]);
  cfg.eligible=()=>true;
  wa.findGroups=async()=>{throw Object.assign(Error('rete'),{code:'ETIMEDOUT'})};
  await sched.tick();const r=sheet.rows[0];assert.equal(r.status,'DA INVIARE');
  r.text='corretto';wa.findGroups=async()=>[{id:'2@g.us'}];
  await sched.tick();assert.equal(r.status,partial?'BLOCCATO':'INVIATO');assert.equal(wa.sent.length,1);
  if(!partial)assert.equal(wa.sent[0].text,'corretto');
});
test('una decisione con maiuscole miste è verificata con il codice attuale',async()=>{
  const {sched,sheet,wa,state}=setup([{...manual,id:'case',to:'1@g.us'}]);
  wa.uncertainFor.add('1@g.us');await sched.tick();
  state.set('case',{decisionCode:'abcdef12'});
  sheet.rows[0].action=' Ricevuto ABCDEF12 ';await sched.tick();
  assert.equal(sheet.rows[0].status,'INVIATO');assert.equal(wa.sent.length,0);
});
for(const failure of ['throw','false'])test('annotazione mancante non equivale a consegna incerta '+failure,async()=>{
  const {sched,sheet,wa,cfg}=setup([{...manual,id:'note',date:'errata'}]);
  cfg.reportClaimFailures=true;
  sheet.update=async()=>{if(failure==='throw')throw Error('offline');return false};
  await assert.rejects(sched.tick(),{code:'SHEET_NOTE'});assert.equal(wa.sent.length,0);
});

test('worker locale applica attesa progressiva durevole solo prima del trasporto',async()=>{
  const {sched,sheet,wa,cfg,clock,state}=setup([{...manual,id:'ritardo',to:'Gruppo'}]);
  cfg.pollMs=30000;let attempts=0;
  wa.findGroups=async()=>{attempts++;throw Object.assign(Error('rete'),{code:'ETIMEDOUT'})};
  await sched.tick();assert.equal(state.get('ritardo').retryAt,clock.t+60000);
  clock.t+=30000;await sched.tick();assert.equal(attempts,1);
  clock.t+=30000;await sched.tick();assert.equal(attempts,2);
  assert.equal(state.get('ritardo').retryAt,clock.t+120000);
  wa.findGroups=async()=>[{id:'1@g.us'}];clock.t+=120000;
  await sched.tick();assert.equal(sheet.rows[0].status,'INVIATO');
});

test('una correzione non autorizza il cambio di indirizzo di un nome già risolto',async()=>{
  const {sched,sheet,wa,cfg}=setup([{...manual,id:'rubrica',to:'Gruppo'}]);
  cfg.eligible=()=>true;
  wa.findGroups=async()=>[{id:'1@g.us'}];
  const send=wa.sendText.bind(wa);
  wa.sendText=async()=>{throw Object.assign(Error('offline'),{definitelyNotSent:true})};
  await sched.tick();
  assert.equal(sheet.rows[0].status,'DA INVIARE');
  sheet.rows[0].text='corretto';
  wa.sendText=send;wa.findGroups=async()=>[{id:'2@g.us'}];
  await sched.tick();
  assert.equal(wa.sent.length,0);
  assert.match(sheet.rows[0].note,/destinatario diverso/);
});

test('ricerca fallita prima dell’aggiornamento senza destinatari già risolti',async()=>{
  const {sched,sheet,wa,cfg,state}=setup([{...manual,id:'legacy',to:'Gruppo'}]);
  cfg.eligible=()=>true;
  wa.findGroups=async()=>{throw Object.assign(Error('rete'),{code:'ETIMEDOUT'})};
  await sched.tick();state.set('legacy',{editable:undefined});
  sheet.rows[0].text='nuovo';wa.findGroups=async()=>[{id:'1@g.us'}];
  await sched.tick();
  assert.equal(wa.sent.length,1);assert.equal(wa.sent[0].text,'nuovo');
});

test('data numerica senza ora non invia né scade, mezzanotte testuale esplicita valida',async()=>{
  const {sheet,wa,sched}=setup([{date:46343,to:'Catechisti',text:'Ciao'}]);
  await sched.tick();
  assert.equal(wa.sent.length,0);
  assert.match(sheet.rows[0].note,/Completa/);
  assert.notEqual(sheet.rows[0].status,'SCADUTO');
  assert.ok(T('17/11/2026 00:00'));
});

test('errore permanente e timeout distinti anche alla scadenza',async()=>{
  const {sheet,wa,sched,clock}=setup([{date:'17/11/2026 10:00',to:'Coro inesistente; +393331234567',text:'Ciao'}]);
  wa.lookupNumber=async()=>{throw Object.assign(Error('timeout'),{code:'ETIMEDOUT'})};
  await sched.tick();
  assert.match(sheet.rows[0].note,/1 — destinatario da correggere/);
  assert.match(sheet.rows[0].note,/2 — tempo di attesa esaurito/);
  clock.t+=181*60000;await sched.tick();
  assert.equal(sheet.rows[0].status,'SCADUTO');
  assert.match(sheet.rows[0].note,/1 — destinatario da correggere/);
  assert.equal(wa.sent.length,0);
});
