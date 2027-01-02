import http from 'node:http';
import { isSimulationId, messageId } from './message-id.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig, requireSheet } from './config.js';
import { acquireLock } from './lock.js';
import { State } from './state.js';
import { safeContactName, parseSheetDate, splitRecipients, formatLocal } from './util.js';

const webRoot = fileURLToPath(new URL('../web/', import.meta.url));
const json = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 100000) throw new Error('Richiesta troppo grande');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
export const sampleRows = (timezone, now = Date.now()) => {
  const [day, month, year] = formatLocal(now, timezone).slice(0, 10).split('/').map(Number);
  const date = (days, hour) => {
    const noon = Date.UTC(year, month - 1, day + days, 12);
    return formatLocal(noon, timezone).slice(0, 10) + ' ' + String(hour).padStart(2, '0') + ':30';
  };
  return [
    { id: 'demo-1', date: date(formatLocal(now,timezone).slice(11,16)>='18:30'?1:0, 18), to: 'Gruppo volontari', text: 'Ciao a tutti! Vi ricordo il nostro incontro di domani alle 18:30. Ci vediamo in sede 🌿', status: 'DA INVIARE', note: '', action: '' },
    { id: 'demo-2', date: date(formatLocal(now,timezone).slice(11,16)<'19:30'?-1:0, 19), to: 'Mario; Anna; Luca', text: 'Tutto confermato per sabato? Fatemi sapere quando riuscite.', status: 'DA VERIFICARE', note: 'Conferma non ricevuta per Anna. Verifica la chat prima di decidere.', action: '' },
    { id: 'demo-3', date: date(1, 9), to: 'Equipe organizzativa', text: 'Buongiorno! Ecco il promemoria per la riunione: portate le vostre idee, al caffè pensiamo noi ☕', status: 'DA INVIARE', note: '', action: '' },
    { id: 'demo-4', date: date(1, 12), to: 'Laura', text: 'Ciao Laura, ti mando il programma aggiornato appena è pronto. A presto!', status: 'DA INVIARE', note: '', action: '' },
    { id: 'demo-5', date: date(2, 17), to: 'Gruppo volontari', text: 'Grazie per esserci stati. È stato bello ritrovarsi e costruire qualcosa insieme.', status: 'DA INVIARE', note: '', action: '' },
    { id: 'demo-6', date: date(-1, 10), to: 'Giulia', text: 'Ciao Giulia, buon compleanno! Ti auguro una giornata bellissima 🎉', status: 'SIMULATO', note: 'Simulazione completata. Nessun messaggio inviato.', action: '' },
    { id: 'demo-7', date: date(-1, 16), to: 'Equipe organizzativa', text: 'Promemoria: raccogliamo le disponibilità entro venerdì.', status: 'SIMULATO', note: 'Simulazione completata. Nessun messaggio inviato.', action: '' },
  ];
};

export async function createDashboard({ cfg = loadConfig(), demo = false, sheet: providedSheet, token: providedToken } = {}) {
  let sheet = providedSheet;
  let token = providedToken || '';
  if (!demo) {
    requireSheet(cfg);
    if (!sheet) { const { GoogleSheet } = await import('./sheet.js'); sheet = new GoogleSheet(cfg, console, { sheetsOnly:true }); }
    fs.mkdirSync(cfg.dataDir, { recursive: true, mode: 0o700 });
    const tokenFile = path.join(cfg.dataDir, 'dashboard-token');
    if (!token) {
      try { token = fs.readFileSync(tokenFile, 'utf8').trim(); }
      catch (e) {
        if (e.code !== 'ENOENT') throw e;
        token = crypto.randomBytes(32).toString('hex');
        try { fs.writeFileSync(tokenFile, token, { flag: 'wx', mode: 0o600 }); }
        catch (writeError) { if (writeError.code !== 'EEXIST') throw writeError; token = fs.readFileSync(tokenFile, 'utf8').trim(); }
      }
    }
    if (token.length < 32) throw new Error('Token dashboard non valido');
  }
  const memory = sampleRows(cfg.timezone);
  let cache;
  const getRows = async () => {
    if (demo) return memory;
    if (!cache || Date.now() - cache.at > 10000) cache = { rows: (await sheet.readMessages()).rows, at: Date.now() };
    return cache.rows;
  };
  const journal = () => demo ? null : new State(path.join(cfg.dataDir, cfg.dryRun ? 'state.dryrun.json' : 'state.json'));
  const demoStates = { 'demo-2': { sent: { Mario: 'confermato' }, jids: {}, inflight: 'Anna', inflightJid: 'demo-anna@s.whatsapp.net', decisionCode: 'abcd1234' } };
  const stateFor = (id, st) => demo ? demoStates[id] : st?.get(id);
  const readRuntime = () => {
    const offline = { updatedAt: 0, ready: false };
    if (demo) return offline;
    let runtime;
    try { runtime = JSON.parse(fs.readFileSync(path.join(cfg.dataDir, 'runtime.json'), 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return offline;
      throw new Error('Stato del worker non leggibile. Verifica prima di procedere.');
    }
    if (!Number.isFinite(runtime?.updatedAt) || Date.now() - runtime.updatedAt >= 90000)
      return runtime?.dryRun===cfg.dryRun && Number.isFinite(runtime.lastCompleted)
        ? {...offline,lastCompleted:runtime.lastCompleted} : offline;
    if (runtime.dryRun !== cfg.dryRun) throw new Error('Modalità diverse tra dashboard e worker. Allinea le configurazioni e riavvia entrambi.');
    return runtime;
  };
  let mutation = Promise.resolve();
  const server = http.createServer(async (req, res) => {
    const host = req.headers.host || '';
    const addressPort = server.address()?.port;
    if (![ `127.0.0.1:${addressPort}`, `localhost:${addressPort}` ].includes(host)) { json(res, 403, { error: 'Host non consentito' }); return; }
    const origin = req.headers.origin;
    if (origin && ![`http://127.0.0.1:${addressPort}`, `http://localhost:${addressPort}`].includes(origin)) { json(res, 403, { error: 'Origine non consentita' }); return; }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, `http://${host}`);
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET') { json(res, 405, { error: 'Metodo non consentito' }); return; }
        const assets = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/logo.svg': ['logo.svg', 'image/svg+xml'] };
        const asset = assets[url.pathname];
        if (!asset) { json(res, 404, { error: 'Pagina non trovata' }); return; }
        res.writeHead(200, { 'Content-Type': `${asset[1]}; charset=utf-8`, 'Cache-Control': 'no-cache' }); res.end(fs.readFileSync(path.join(webRoot, asset[0]))); return;
      }
      if (url.pathname === '/api/info' && req.method === 'GET') { json(res, 200, { demo, requiresToken: !demo }); return; }
      if (req.headers['x-wa-client'] !== 'dashboard') { json(res, 403, { error: 'Richiesta non consentita' }); return; }
      const supplied = String(req.headers.authorization || '').replace(/^Bearer /, '');
      if (!demo && (Buffer.byteLength(supplied) !== Buffer.byteLength(token) || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(token)))) { json(res, 401, { error: 'Inserisci il codice di accesso della dashboard.' }); return; }
      if (url.pathname === '/api/state' && req.method === 'GET') {
        const rows = await getRows(); const st = journal();
        const runtime = readRuntime();
        const contacts = demo ? [ ['Mario', 'Persona'], ['Anna', 'Persona'], ['Luca', 'Persona'], ['Laura', 'Persona'], ['Giulia', 'Persona'], ['Gruppo volontari', 'Gruppo'], ['Equipe organizzativa', 'Gruppo'] ] : [...await sheet.readRubrica({display:true})].filter(([name,value])=>value && safeContactName(name)).map(([name, value]) => [name, /@g\.us$/.test(value) || !/^[+\d]/.test(value) ? 'Gruppo o alias' : 'Persona']);
        const enriched = rows.filter(r => r.to || r.text || r.date).map(r => {
          const s = stateFor(r.id, st);
          const {pollCell, ...visible}=r;
          return { ...visible, simulation: isSimulationId(r.id), status: r.status.trim().toUpperCase(), when: parseSheetDate(r.date, cfg.timezone), delivered: Object.keys(s?.sent || {}), uncertain: s?.inflight || null, decisionCode: s?.inflightJid ? s.decisionCode || null : null };
        });
        json(res, 200, { demo, dryRun: cfg.dryRun, timezone: cfg.timezone, stopping: Boolean(runtime.stopping), ready: demo ? false : !runtime.stopping && runtime.ready && Date.now() - runtime.updatedAt < 90000,
          lastCompleted:runtime.lastCompleted, workerAlive: !demo && !runtime.stopping && Date.now() - runtime.updatedAt < 90000, rows: enriched, contacts,
          sheetUrl: demo ? null : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(cfg.sheetId)}/edit` }); return;
      }
      if (req.method !== 'POST') { json(res, 404, { error: 'Operazione non trovata' }); return; }
      const payload = await body(req);
      const apply = async () => {
        readRuntime();
        if (url.pathname === '/api/messages') {
          const { date, to, text, id } = payload;
          if (typeof date !== 'string' || typeof to !== 'string' || typeof text !== 'string' || !splitRecipients(to).length || !text.trim() || text.length > 4000 || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id || '')) throw new Error('Completa data, destinatari e testo.');
          const when = parseSheetDate(date, cfg.timezone);
          if (when === null || when <= Date.now()) throw new Error('Scegli un orario futuro e valido nel fuso indicato.');
          cache = null;
          const simulationId = messageId(id, {simulation:true});
          const savedId = !demo && cfg.dryRun ? simulationId : id;
          const existing = (await getRows()).filter(r => r.id === id || r.id === simulationId);
          if (existing.length) {
            const row = existing[0];
            if (existing.length===1 && row.id===savedId && row.to===to && row.text===text &&
                row.date===date && !row.poll && !row.pollError) return { ok:true,id };
            throw new Error('ID già utilizzato per dati diversi o duplicati. Controlla il foglio e riapri la composizione.');
          }
          if (demo) memory.push({ date, to, text, id, status: 'DA INVIARE', note: '', action: '' });
          else {
            const requests = new State(path.join(cfg.dataDir, 'dashboard-requests.json'));
            if (requests.get(id)) throw new Error('Creazione già tentata con esito incerto. Verifica il foglio prima di creare un nuovo messaggio.');
            requests.set(id, { attemptedAt: Date.now() });
            await sheet.appendMessage({ date, to, text, id:savedId });
          }
          cache = null; return { ok: true, id };
        }
        const match = url.pathname.match(/^\/api\/messages\/([^/]+)\/(decision|retry)$/);
        if (!match) throw new Error('Operazione non trovata');
        cache = null;
        const row = (await getRows()).find(r => r.id === match[1]);
        if (!row) throw new Error('Messaggio non trovato');
        const st = stateFor(row.id, journal());
        const update = async patch => {
          if (!await sheet.update(row.id, patch, row)) throw new Error('Riga cambiata o assente. Aggiorna la pagina e ricontrolla.');
        };
        if (match[2] === 'decision') {
          if (row.status.trim().toUpperCase() !== 'DA VERIFICARE' || !st?.inflight || !st.inflightJid || !st.decisionCode || payload.code !== st.decisionCode || !['RICEVUTO', 'NON RICEVUTO'].includes(payload.decision)) throw new Error('Verifica non più attuale o registro incompleto: aggiorna la pagina.');
          const action = `${payload.decision} ${payload.code}`;
          if (demo) { row.action = action; row.note = 'Decisione registrata nella demo. Nessun invio reale.'; row.status = 'DA INVIARE'; delete demoStates[row.id]; }
          else await update({ action });
        } else {
          if (st?.inflight || !['ERRORE', 'PARZIALE'].includes(row.status.trim().toUpperCase())) throw new Error('Questo messaggio richiede una verifica o una nuova programmazione.');
          const due = st?.resumeAt || parseSheetDate(row.date, cfg.timezone);
          if (!due || Date.now() - due > cfg.maxLateMs) throw new Error('Orario non valido o ritardo massimo superato. Crea una nuova programmazione per i soli mancanti.');
          if (demo) row.status = 'DA INVIARE'; else await update({ status: 'DA INVIARE', action: '' });
        }
        cache = null; return { ok: true };
      };
      const work = mutation.then(async()=>{
        if (demo) return apply();
        const release=acquireLock(path.join(cfg.dataDir,'dashboard-write.sqlite'));
        try {
          if (fs.existsSync(path.join(cfg.dataDir,'retired.json'))) throw Error('Installazione disattivata per migrazione. Scrittura bloccata.');
          return await apply();
        } finally { release(); }
      }); mutation = work.catch(() => {});
      json(res, 200, await work);
    } catch (e) { json(res, 400, { error: e.message }); }
  });
  server.requestTimeout = 30000;
  return { server, token, demo };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cfg = loadConfig();
  createDashboard({ cfg, demo: process.argv.includes('--demo') }).then(({ server, demo }) => {
    server.on('error', error => { console.error(`Dashboard non avviata: ${error.message}`); process.exit(1); });
    server.listen(cfg.uiPort, '127.0.0.1', () => {
      console.log(`Ritmo ${demo ? 'DEMO (dati fittizi, nessun invio)' : 'dashboard privata'}: http://127.0.0.1:${cfg.uiPort}`);
      if (!demo) console.log('Per accedere, leggi dashboard-token nella cartella dati privata.');
    });
  }).catch(e => { console.error(e.message); process.exit(1); });
}
