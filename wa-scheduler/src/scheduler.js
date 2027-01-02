import crypto from 'node:crypto';
import { normalizePoll } from './poll.js';
import { retiredProbe, isLiveId, isSimulationId, messageId } from './message-id.js';
import { readDecision, haltedStatus, wrongFile, shortNumericName as numericName, formatLocal, looksLikePhone, normalizePhone, norm, parseSheetDate, randBetween, sleep as realSleep, splitRecipients } from './util.js';

const halted = r => haltedStatus(r.status);
const transientLookup = e => ['ETIMEDOUT','ECONNRESET','EAI_AGAIN','ENETUNREACH'].includes(e.code)
  || e.name === 'TimeoutError' || [408,428,429,500,502,503,504].includes(e.output?.statusCode ?? e.response?.status ?? e.status ?? e.code)
  || ['ETIMEDOUT','ECONNRESET','EAI_AGAIN','ENETUNREACH'].includes(e.cause?.code)
  || /\b(?:timed? out|timeout)\b/i.test(e.message);
// Only fixed categories leave the worker. Classification never grants a retry.
const retryReasons = {
  DESTINATARIO:'destinatario da correggere', RUBRICA:'Rubrica non disponibile', OFFLINE:'WhatsApp scollegato',
  TIMEOUT:'tempo di attesa esaurito', QUOTA:'limite di richieste',
  RETE:'connessione interrotta', RICERCA:'verifica del destinatario non riuscita',
  TRASPORTO:'invio non avviato', SERVIZIO:'servizio temporaneamente non disponibile',
};
function retryReason(error, fallback) {
  const code=error?.output?.statusCode ?? error?.response?.status ?? error?.status ?? error?.code ?? error?.cause?.code;
  if (code==='CONTACTS_UNAVAILABLE') return 'RUBRICA';
  if (code===429) return 'QUOTA';
  if ([500,502,503].includes(code)) return 'SERVIZIO';
  if (['ETIMEDOUT',408,504].includes(code) || error?.name==='TimeoutError' || /timed? out|timeout/i.test(error?.message)) return 'TIMEOUT';
  if (code===428 || error?.retryConnection || /WhatsApp (non collegato|scollegato)/.test(error?.message)) return 'OFFLINE';
  if (['ECONNRESET','EAI_AGAIN','ENETUNREACH'].includes(code)) return 'RETE';
  return fallback;
}
const bareNumber = label => looksLikePhone(label) && !numericName(label) && !/^(?:\+|00)/.test(label);
const directRecipient = label => (looksLikePhone(label) && !numericName(label)) || /@(g\.us|s\.whatsapp\.net|lid)$/.test(label);
const PENDING = new Set(['', 'DA INVIARE']);
const statusOf = r => String(r.status ?? '').trim().toUpperCase();
const blank = r => !r.date && !r.to.trim() && !r.text.trim();
export const fingerprint = (r, timezone) => crypto.createHash('sha256').update(JSON.stringify([
  parseSheetDate(r.date, timezone), splitRecipients(r.to), r.text, r.poll || null,
])).digest('hex');

export class Scheduler {
  constructor({ sheet, wa, state, cfg, log, guard = { async assert() {} }, now = () => Date.now(), sleep = realSleep, rand = randBetween }) {
    Object.assign(this, { sheet, wa, state, cfg, log, guard, now, sleep, rand });
    this.instanceId = crypto.randomUUID();
    this.running = false;
    this.stopping = false;
    this.sentInTick = false;
    this.rubrica = new Map();
  }

  async tick() {
    if (this.running || this.stopping) return;
    this.running = true;
    this.sentInTick = false;
    this.writeFailed = false;
    this.noteFailed = false;
    try {
      await this.#tick();
      if (this.writeFailed && this.cfg.reportClaimFailures) {
        throw Object.assign(new Error('Esito non registrato sul foglio'), { code: 'SHEET_RESULT' });
      }
      if (this.noteFailed && this.cfg.reportClaimFailures)
        throw Object.assign(Error('Annotazione non salvata sul foglio'),{code:'SHEET_NOTE'});
    } finally { this.running = false; }
  }

  // Only sheet operations on a single row are isolated. Journal and lease
  // failures must still abort the entire tick.
  async #rowWrite(operation, annotation=false) {
    try {
      const result=await operation();
      if (annotation && result===false) this.noteFailed=true;
      return result;
    }
    catch (error) {
      const status = error.httpStatus ?? error.response?.status ?? error.code;
      if (error.fatal || status === 401 || status === 429 || status >= 500) throw error;
      if (annotation) this.noteFailed=true; else this.writeFailed = true;
      this.log.warn('Scrittura riga fallita. Proseguo con le altre righe.');
      return false;
    }
  }

  async #tick() {
    await this.guard.assert();
    const { rows } = await this.sheet.readMessages();
    const counts = new Map();
    for (const r of rows) if (r.id) counts.set(r.id, (counts.get(r.id) || 0) + 1);
    const selected = rows.filter(r => r.id !== retiredProbe && (!this.cfg.eligible || this.cfg.eligible(r)) &&
      !(this.cfg.dryRun && isLiveId(r.id)));
    const fresh = selected.filter(r => !blank(r) && !r.id && PENDING.has(statusOf(r)));
    for (const r of fresh) {
      r.batchRow = r.row; // The cloud batch selected this row before it had an ID.
      r.id = messageId(crypto.randomUUID(), { simulation: this.cfg.dryRun });
    }
    for (let start=0; start<fresh.length; start+=100) {
      const group=fresh.slice(start,start+100);
      if (group.length>1) {
        try {
          if (await this.sheet.setIds(group) !== false) continue;
        } catch (error) {
          // A changed snapshot is detected before dispatch. Never replay a
          // batch whose write outcome may be unknown.
          if (!error.snapshotChanged) throw error;
        }
      }
      for (const row of group) {
        if (await this.#rowWrite(() => this.sheet.setIds([row])) === false) row.id = '';
      }
    }

    const usable = [];
    for (const r of selected) {
      if (this.stopping) { this.cfg.eligible?.defer?.(r); continue; }
      if (blank(r) || !r.id) continue;
      if (counts.get(r.id) > 1) {
        const note = '⚠ ID duplicato: verifica la copia. Per gli allegati crea un nuovo messaggio con il file.';
        if (PENDING.has(statusOf(r)) && r.note !== note)
          await this.#rowWrite(() => this.sheet.annotate?.(r.row, note, r.id),true);
        this.log.warn(`ID duplicato ${r.id}: nessuna delle copie viene inviata.`);
        continue;
      }
      // A suspended cloud batch belongs to the journal of its original mode.
      const claimMode = /^in corso · (live|prova) · /.exec(r.note)?.[1];
      if (statusOf(r) === 'IN INVIO' && claimMode && claimMode !== (this.cfg.dryRun ? 'prova' : 'live')) continue;
      if (halted(r)) {
        if (/^in corso · (live|prova) · /.test(r.note)) await this.#recordHalt(r);
        continue;
      }
      if (await this.#recover(r) === false) continue;
      // A recovery probe may reconcile the journal but cannot transport.
      if (this.cfg.eligible?.recoverOnly?.(r)) continue;
      usable.push(r);
    }

    const due = [];
    for (const r of usable) {
      if (this.stopping) { this.cfg.eligible?.defer?.(r); continue; }
      const previous = await this.state.get(r.id);
      if (previous?.inflight || previous?.finalStatus === 'DA VERIFICARE') continue;
      if (!PENDING.has(statusOf(r))) continue;
      const when = parseSheetDate(r.date, this.cfg.timezone);
      let problem;
      if (!r.date) problem = 'manca data e ora';
      else if (Number.isInteger(r.date)) problem = "Completa l'orario. Per mezzanotte inserisci la data come testo con 00:00.";
      else if (when === null) problem = 'data/ora non valida o inesistente nel fuso (gg/mm/aaaa hh:mm)';
      else if (!splitRecipients(r.to).length) problem = 'manca il destinatario';
      else if (wrongFile(r)) problem = 'Copia senza allegato valido. Crea un nuovo messaggio e carica il file.';
      else if (r.pollError) problem = r.pollError;
      else if (r.id.startsWith('poll-') && !r.poll) problem = 'mancano le opzioni del sondaggio nella colonna H';
      else if (!r.text.trim() && !r.id.startsWith('file-')) problem = 'manca il testo';
      else if (r.poll) {
        try {
          r.poll = normalizePoll(r.poll);
          if (r.id.startsWith('file-') || r.text.trim() !== r.poll.name)
            problem = 'sondaggio incoerente. Controlla testo in C, tipo di messaggio e domanda in H';
        }
        catch (error) { problem = error.message; }
      }
      if (!Number.isInteger(r.date) && !this.cfg.dryRun && isSimulationId(r.id) && when !== null && when <= this.now()) {
        await this.#finish(r, 'SIMULATO', 'Riga creata in simulazione. Nessun invio reale.');
        continue;
      }
      if (problem) { await this.#note(r, `⚠ ${problem}`); continue; }
      if (r.note.startsWith('⚠ ')) await this.#note(r, '');
      if (when > this.now()) continue;
      // A stale row needs no WhatsApp session, even during an outage.
      if (this.now() - (previous?.resumeAt || when) > this.cfg.maxLateMs) {
        await this.#process({ ...r, when, recipients: splitRecipients(r.to) }, true);
        continue;
      }
      if (this.cfg.eligible?.expiryOnly?.(r)) {
        // A more recent manual decision can move the actual expiry forward.
        this.cfg.eligible.defer?.(r);
        continue;
      }
      if (!this.cfg.eligible && previous?.retryAt>this.now() &&
          previous.finalStatus==='DA INVIARE' && previous.fingerprint===fingerprint(r,this.cfg.timezone)) continue;
      due.push({ ...r, when, recipients: splitRecipients(r.to) });
    }
    if (!due.length || this.stopping || !this.wa.isReady()) return;
    // Cloud sockets reconnect on demand. A failure here leaves all pending rows
    // untouched so the next scheduled invocation can retry safely.
    await this.wa.prepare?.();
    const needsContacts = due.some(r => r.recipients.some(label =>
      (bareNumber(label) || !directRecipient(label)) && !(this.wa.selfJid && norm(label) === 'me stesso')));
    this.rubrica = new Map();
    if (needsContacts) {
      try { this.rubrica = await this.sheet.readRubrica(); }
      catch (error) {
        if (error.fatal) throw error;
        this.rubrica = null;
        this.log.warn('Rubrica non disponibile. Proseguo con i destinatari espliciti.');
      }
    }
    due.sort((a, b) => a.when - b.when || a.row - b.row);
    let claimFailed = false;
    for (const r of due) {
      if (this.stopping) { this.cfg.eligible?.defer?.(r); continue; }
      // A reference belongs to one attempt only, even across early returns.
      const scope = { id: r.id };
      try {
        if (await this.#process({ ...r, scope }) === false) claimFailed = true;
      } finally {
        if (scope.binding) await this.#rowWrite(() => scope.binding.release());
      }
    }
    if (claimFailed && this.cfg.reportClaimFailures) throw Object.assign(new Error('Prenotazione sul foglio non riuscita'), { code: 'SHEET_CLAIM' });
  }

  async #note(r, note) {
    if (r.note === note) return;
    if (await this.#rowWrite(() => this.sheet.update(r.id, { note }, r),true)) r.note = note;
  }

  // The operator owns the status. Replace only the matching reservation note.
  async #recordHalt(row) {
    const st = await this.state.get(row.id);
    if (!st) return false;
    const edited = st.fingerprint && st.fingerprint !== fingerprint(row, this.cfg.timezone);
    if (st.reservation && st.reservation.token !== row.note) return false;
    const delivered = Object.keys(st.sent || {});
    const parts = [];
    if (delivered.length) parts.push((this.cfg.dryRun ? 'Simulato per: ' : 'Già inviato a: ') + delivered.join('; ') + '.');
    if (st.inflight || st.finalStatus === 'DA VERIFICARE') parts.push(this.#uncertainNote(row, st));
    const legacyPause = st.version === 3 && st.resumePending && !st.reservation && !st.finalStatus &&
      !st.inflight && !st.inflightJid && !st.decisionCode &&
      new RegExp('^in corso · ' + (this.cfg.dryRun ? 'prova' : 'live') + ' · [^ ]+ · [0-9]+$').test(row.note);
    if (!parts.length && (st.reservation?.token === row.note || legacyPause))
      parts.push('Prenotazione interrotta prima dell’invio.');
    if (edited && parts.length) parts.unshift('Riga modificata. Esito riferito alla versione precedente.');
    if (!parts.length) return false;
    return this.#rowWrite(() => this.sheet.update(row.id, {note: parts.join(' ')}, row));
  }

  async #recover(r) {
    let st = await this.state.get(r.id);
    // A previous technical stop must never undo a cancellation or a terminal state.
    if (statusOf(r)==='BLOCCATO') return false;
    if (st?.resumePending && !['IN INVIO','DA VERIFICARE','DA INVIARE',''].includes(statusOf(r))) return false;
    // A user resetting only the sheet status cannot change the delivery time.
    if (PENDING.has(statusOf(r)) && !st?.inflight && !st?.inflightJid && st?.fingerprint &&
        st.finalStatus===(this.cfg.dryRun?'SIMULATO':'INVIATO')) {
      const recipients=splitRecipients(r.to);
      if (st.fingerprint!==fingerprint(r,this.cfg.timezone) || r.pollError || wrongFile(r) ||
          !recipients.length || !recipients.every(rec=>Object.hasOwn(st.sent||{},rec) && st.sent[rec])) {
        await this.#changedResult(r,st);
      } else {
        await this.#writeResult(r,st.finalStatus,st.finalNote || 'Esito già registrato.');
      }
      return false;
    }
    if (st?.inflight && st.finalStatus !== 'DA VERIFICARE') {
      st = { ...st, finalStatus: 'DA VERIFICARE', decisionCode: st.decisionCode || crypto.randomBytes(4).toString('hex') };
      await this.state.set(r.id, st);
    }
    // Never apply a persisted outcome or a decision to a replacement message.
    if ((st?.resumePending || st?.finalStatus === 'DA VERIFICARE' ||
         (statusOf(r)==='IN INVIO' && st?.finalStatus)) && st.fingerprint &&
        (st.fingerprint !== fingerprint(r,this.cfg.timezone) || r.pollError || wrongFile(r))) {
      await this.#changedResult(r, st);
      return false;
    }
    if (st?.finalStatus === 'DA VERIFICARE') {
      if (!st.decisionCode) { st.decisionCode = crypto.randomBytes(4).toString('hex'); await this.state.set(r.id, st); }
      const action = String(r.action || '').trim();
      const match = readDecision(action);
      if (statusOf(r) === 'DA VERIFICARE' && match && match.code === st.decisionCode && st.inflight && st.inflightJid) {
        const sent = Object.assign(Object.create(null), st.sent);
        const jids = { ...st.jids };
        if (match.verb === 'RICEVUTO') {
          sent[st.inflight] = `Confermato manualmente il ${formatLocal(this.now(), this.cfg.timezone)}`;
          if (st.inflightJid) jids[st.inflightJid] = st.inflight;
        }
        const decisions = [...(st.decisions || []), { action, recipient: st.inflight, at: this.now() }];
        await this.state.set(r.id, { sent, jids, decisions, inflight: null, inflightJid: null, decisionCode: null,
          finalStatus: null, finalNote: null, resumeAt: this.now(), resumePending: true });
        st = await this.state.get(r.id);
      } else {
        const note = this.#uncertainNote(r, st);
        if (statusOf(r)==='DA VERIFICARE' && match) {
          // Consume a stale command only if the entire snapshot still matches.
          const warning='Codice non valido per questa verifica. ' + note;
          await this.#rowWrite(() => this.sheet.update(r.id,{note:warning,action:''},r));
          return false;
        }
        if (statusOf(r)==='DA VERIFICARE' && r.note==='Codice non valido per questa verifica. '+note) return false;
        if (statusOf(r) !== 'DA VERIFICARE' || r.note !== note) await this.#writeResult(r, 'DA VERIFICARE', note);
        r.status = 'DA VERIFICARE'; r.note = note;
        return;
      }
    }
    if (st?.resumePending) {
      if (wrongFile(r)) return false;
      const action = r.id.startsWith('file-') ? 'ALLEGATO:' + r.id : '';
      const recipients = splitRecipients(r.to);
      if (recipients.length && recipients.every(rec => Object.hasOwn(st.sent || {},rec) && st.sent[rec])) {
        // The last manual confirmation is conclusive even if the socket is down.
        const status = this.cfg.dryRun ? 'SIMULATO' : 'INVIATO';
        const note = 'Confermato per tutti i destinatari: ' + recipients.join('; ');
        if (await this.#rowWrite(() => this.sheet.update(r.id,{status,note,action},r)))
          await this.state.set(r.id,{resumePending:false,reservation:null,finalStatus:status,finalNote:note});
        return false;
      }
      const note = 'Ripresa in corso per i soli destinatari mancanti.';
      if (!(await this.#rowWrite(() => this.sheet.update(r.id, { status: 'DA INVIARE', note, action }, r)))) return false;
      await this.state.set(r.id, { resumePending: false });
      r.status = 'DA INVIARE'; r.action = action; r.note = note; return;
    }
    if (statusOf(r) !== 'IN INVIO') return;
    if (st?.reservation && !st.inflight && !st.finalStatus) {
      // Only a matching reservation without a transport checkpoint is safe to repeat.
      const { token, dryRun } = st.reservation;
      if (token !== r.note || dryRun !== this.cfg.dryRun || r.pollError ||
          st.fingerprint !== fingerprint(r, this.cfg.timezone)) {
        await this.#finish(r, 'BLOCCATO', 'Prenotazione modificata. Verifica la riga e il registro.');
        return false;
      }
      // The last transport may already be durably recorded. Finalize before
      // checking lateness, without opening WhatsApp or loading an attachment.
      const recipients = splitRecipients(r.to);
      if (recipients.length && recipients.every(rec => Object.hasOwn(st.sent || {}, rec) && st.sent[rec])) {
        const status = dryRun ? 'SIMULATO' : 'INVIATO';
        const label = dryRun ? 'Prova, nessun invio reale' : 'Invio già registrato';
        await this.#finish(r, status, label + ' per: ' + recipients.join('; '));
        return false;
      }
      const note = 'Prenotazione interrotta prima dell’invio. Ripresa dei soli mancanti.';
      if (!await this.#rowWrite(() => this.sheet.update(r.id, { status: 'DA INVIARE', note }, r))) return false;
      r.status = 'DA INVIARE'; r.note = note;
      return;
    }
    if (st?.finalStatus) {
      await this.#writeResult(r, st.finalStatus, st.finalNote || '');
      r.status = st.finalStatus; return;
    }
    if (st?.version === 3 && !st.inflight) {
      const status = Object.keys(st.sent || {}).length ? 'PARZIALE' : 'ERRORE';
      await this.#finish(r, status, 'Interrotto prima del prossimo invio. Nessun destinatario in volo. Per riprovare metti DA INVIARE.');
      r.status = status; return;
    }
    const note = 'Registro del vecchio invio assente o incompleto. Controlla TUTTI i destinatari su WhatsApp e crea nuove righe soltanto per quelli mancanti. Non cancellare il vecchio registro.';
    await this.state.set(r.id, { finalStatus: 'DA VERIFICARE', finalNote: note });
    await this.#writeResult(r, 'DA VERIFICARE', note);
    r.status = 'DA VERIFICARE';
  }

  #uncertainNote(r, st) {
    if (!st.inflight) return st.finalNote || 'Registro incompleto: verifica tutti i destinatari prima di creare nuove righe.';
    if (!st.inflightJid) return `ESITO INCERTO per: ${st.inflight}. Il vecchio registro non contiene l'ID WhatsApp del destinatario. Verifica tutti i destinatari su WhatsApp e crea nuove righe soltanto per i mancanti. Questa riga resta bloccata: non si indovina l'identità dal contenuto attuale della rubrica.`;
    const recipients = splitRecipients(r.to);
    const remaining = recipients.filter(x => !Object.hasOwn(st.sent || {}, x) && x !== st.inflight);
    const refusal = st.ackError ? 'Rifiuto WhatsApp (' + st.ackError + '). Nessun reinvio automatico. ' : '';
    return refusal + `ESITO INCERTO per: ${st.inflight}. Già inviato a: ${Object.keys(st.sent || {}).join('; ') || 'nessuno'}. ` +
      `Non tentati/rimasti: ${remaining.join('; ') || 'nessuno'}. Controlla su WhatsApp. Nella colonna Azione scrivi ` +
      `RICEVUTO ${st.decisionCode} per confermare SOLO questo destinatario e proseguire con gli altri; ` +
      `NON RICEVUTO ${st.decisionCode} per ritentarlo e proseguire. Un tentativo senza conferma può ancora arrivare in ritardo: evita decisioni affrettate.`;
  }

  async #process(r, expiredOnly = false) {
    const tz = this.cfg.timezone;
    const prev = await this.state.get(r.id) || {};
    const fp = fingerprint(r, tz);
    // Allow edits after a bare reservation or a recorded safe failure without any sends.
    // Once transport starts the reservation is cleared atomically with inflight.
    const unstarted = prev.version === 3 && prev.reservation?.token &&
      prev.reservation.dryRun === this.cfg.dryRun && !prev.inflight && !prev.inflightJid &&
      !prev.finalStatus && !prev.decisionCode && !prev.decisions?.length && !prev.resumePending &&
      !Object.keys(prev.sent || {}).length && !Object.keys(prev.jids || {}).length &&
      !Object.keys(prev.labels || {}).length && PENDING.has(statusOf(r));
    const safeLegacyRetry = prev.editable===undefined && prev.finalStatus==='DA INVIARE' &&
      !prev.reservation && !prev.ackError && !Object.keys(prev.labels||{}).length;
    const editable = prev.version===3 && (prev.editable===true || safeLegacyRetry) &&
      ['DA INVIARE','ERRORE'].includes(prev.finalStatus) && !prev.inflight && !prev.inflightJid &&
      !prev.decisionCode && !prev.decisions?.length && !prev.resumePending && !prev.resumeAt &&
      !Object.keys(prev.sent||{}).length && !Object.keys(prev.jids||{}).length;
    if (prev.fingerprint && prev.fingerprint !== fp && !unstarted && !editable) {
      await this.#finish(r, 'BLOCCATO', 'Contenuto, destinatari o data cambiati dopo la prenotazione: crea una NUOVA riga con ID vuoto. Il vecchio ID conserva lo storico.');
      return;
    }
    const dueSince = prev.resumeAt || r.when;
    if (this.now() - dueSince > this.cfg.maxLateMs) {
      const delivered = Object.keys(prev.sent || {});
      const history = delivered.length ? ' Già inviato a: ' + delivered.join('; ') + '.' : '';
      const prior=r.note?.startsWith('Mancanti per posizione in elenco:') && r.note.includes('destinatario da correggere')
        ? ' '+r.note.split('. ')[0]+'.' : '';
      await this.#finish(r, 'SCADUTO', `Doveva partire il ${formatLocal(r.when, tz)}: ritardo oltre il limite, nessun nuovo invio.${history}${prior} Crea una nuova riga solo per i mancanti.`);
      return;
    }
    if (expiredOnly || this.stopping) return;
    const token = `in corso · ${this.cfg.dryRun ? 'prova' : 'live'} · ${this.instanceId} · ${this.now()}`;
    const reservation = { token, dryRun: this.cfg.dryRun };
    if (r.scope) r.scope.token = token;
    const sent = Object.assign(Object.create(null), prev.sent);
    const jids = Object.fromEntries(Object.entries(prev.jids || {}).filter(([, rec]) => sent[rec]));
    // An edit to the text cannot authorize a different address for the same name.
    const labels = Object.assign(Object.create(null), prev.labels);
    try {
      // GoogleSheet.update already verifies the ID and the bound row before writing.
      const latest = this.sheet.verifiesClaims ? r : await this.sheet.get(r.id);
      if (!latest || wrongFile(latest) || !PENDING.has(statusOf(latest)) ||
          (latest.text !== undefined && fingerprint(latest, tz) !== fp)) return false;
      await this.state.set(r.id, { version: 3, editable:false, fingerprint: fp, claimedAt: this.now(), sent, jids, labels,
        reservation,
        inflight: null, inflightJid: null, finalStatus: null, finalNote: null });
      if (!(await this.sheet.update(r.id, { status: 'IN INVIO', note: token }, r, r.scope))) throw Error('Riga non aggiornata');
      if (!(await this.#claimValid(r, token))) throw Error('Prenotazione non confermata');
    } catch (e) {
      if (e.fatal) throw e;
      this.log.warn(`Prenotazione non riuscita: ${e.message}`);
      return false;
    }
    const failed = Object.create(null);
    const reasons = new Map();
    let attachment;
    if (r.id.startsWith('file-') && !this.cfg.dryRun) {
      if (!this.wa.loadAttachment) {
        await this.#finish(r, 'ERRORE', 'Questo motore non supporta gli allegati. Nessun nuovo invio effettuato.');
        return;
      }
      try {
        attachment = await this.wa.loadAttachment(r.id);
      } catch (error) {
        if (error.fatal) throw error;
        if (transientLookup(error)) {
          this.log.retry?.({ALLEGATO:1});
          await this.#finish(r, 'DA INVIARE', 'Recupero allegato temporaneamente non disponibile. Riprovo entro il limite di ritardo.');
          return;
        }
        await this.#finish(r, 'ERRORE', 'Allegato non recuperabile. Nessun nuovo invio effettuato.');
        return;
      }
    }
    let retryLookup = false;
    let retrySafe = false;
    let uncertain = false;
    for (const rec of r.recipients) {
      if (sent[rec]) continue;
      if (this.stopping && !uncertain) {
        this.cfg.eligible?.defer?.(r);
        await this.state.set(r.id, { resumePending: true });
        return;
      }
      if (uncertain || this.stopping) { failed[rec] = 'non tentato'; continue; }
      let jid;
      try {
        if (!this.wa.isReady() && !(await this.wa.waitReady(30_000))) {
          retryLookup = true;
          reasons.set(rec,'OFFLINE');
          break; // Avoid waiting 30 seconds for every remaining recipient while offline.
        }
        jid = await this.#resolve(rec);
        if (labels[rec] && labels[rec] !== jid) throw new Error('La rubrica punta a un destinatario diverso: usa una nuova riga.');
        labels[rec] = jid;
        if (jids[jid]) { sent[rec] = `Stesso destinatario di ${jids[jid]}`; await this.state.set(r.id, { sent, labels }); continue; }
        if (!(await this.wa.waitReady(30_000))) throw Object.assign(new Error('WhatsApp non collegato'), { definitelyNotSent: true });
      } catch (e) {
        if (e.fatal) throw e;
        const temporary=e.definitelyNotSent || transientLookup(e);
        if (temporary) retryLookup = true;
        reasons.set(rec,retryReason(e,temporary?'RICERCA':'DESTINATARIO'));
        failed[rec] = e.message;
        continue;
      }
      if (this.sentInTick) await this.sleep(this.rand(this.cfg.delayMinMs, this.cfg.delayMaxMs));
      if (this.stopping) {
        this.cfg.eligible?.defer?.(r);
        await this.state.set(r.id, { resumePending: true });
        return;
      }
      await this.guard.assert();
      if (!(await this.#claimValid(r, token))) {
        const changed = await this.sheet.get(r.id);
        if (!changed) return;
        if (halted(changed)) {
          if (changed.note === token) await this.#recordHalt(changed);
          return;
        }
        await this.#finish(r, 'BLOCCATO', 'Riga modificata o prenotazione cambiata durante l\'invio. Verifica lo storico prima di riprendere.'); return;
      }
      // Keep the reservation until the last durable checkpoint. Recheck the
      // gate after persistence too: a pause can race the journal write.
      const pause = async () => {
        this.stopping = true;
        this.cfg.eligible?.defer?.(r);
        await this.state.set(r.id, { reservation, inflight:null, inflightJid:null,
          decisionCode:null, resumePending:true });
      };
      const expired = () => this.now() - dueSince > this.cfg.maxLateMs;
      const expire = () => this.#finish(r, 'SCADUTO', 'Limite di ritardo superato. Già inviato a: ' + (Object.keys(sent).join('; ') || 'nessuno') + '. Verifica i mancanti prima di riprogrammare.');
      if (this.stopping) return pause();
      const ready = !this.guard.canContinue || await this.guard.canContinue();
      if (!ready || this.stopping) return pause();
      if (expired()) return expire();
      const decisionCode = crypto.randomBytes(4).toString('hex');
      await this.state.set(r.id, { reservation: null, inflight: rec, inflightJid: jid, decisionCode, labels, ackError: null });
      let allowed = false;
      try {
        allowed = !this.guard.canContinue || await this.guard.canContinue();
      } finally {
        if (!allowed || this.stopping) await pause();
      }
      if (!allowed || this.stopping) return;
      if (expired()) {
        await this.state.set(r.id, { reservation, inflight:null, inflightJid:null, decisionCode:null });
        return expire();
      }
      try {
        if (r.poll) await this.wa.sendPoll(jid, r.poll);
        else await this.wa.sendText(jid, r.text, attachment);
      } catch (e) {
        if (e.definitelyNotSent !== true) this.sentInTick = true;
        if (e.definitelyNotSent === true) {
          retrySafe = true;
          if (e.retryConnection === true) retryLookup = true;
          reasons.set(rec,retryReason(e,'TRASPORTO'));
          failed[rec] = e.message;
          await this.state.set(r.id, { reservation, inflight: null, inflightJid: null, decisionCode: null });
        } else {
          uncertain = true;
          await this.state.set(r.id, { finalStatus: 'DA VERIFICARE', ackError: e.ackError || null });
          this.log.error(`Esito incerto per ${rec}: ${e.message}`);
        }
        continue;
      }
      this.sentInTick = true;
      sent[rec] = formatLocal(this.now(), tz);
      jids[jid] = rec;
      // Se il salvataggio fallisce, si esce: il checkpoint precedente resta "in volo".
      await this.state.set(r.id, { reservation, sent, jids, labels, inflight: null, inflightJid: null, decisionCode: null });
      this.log.info(`${this.cfg.dryRun ? 'Simulato' : 'Inviato'} a ${rec} (riga ${r.row}).`);
    }
    if (uncertain) { await this.#finish(r, 'DA VERIFICARE', this.#uncertainNote(r, await this.state.get(r.id))); return; }
    if (retryLookup || (retrySafe && this.cfg.eligible)) {
      // Only a confirmed non-delivery can enter the automatic retry queue.
      // Keep the journal of delivered recipients and the original deadline.
      const grouped=new Map();
      r.recipients.forEach((rec,index)=>{
        if (sent[rec]) return;
        const reason=reasons.get(rec) || 'NON_TENTATO';
        if (!grouped.has(reason)) grouped.set(reason,[]);
        grouped.get(reason).push(index+1);
      });
      this.log.retry?.(Object.fromEntries([...grouped].map(([key,positions])=>[key,positions.length])));
      const details=[...grouped].map(([key,positions])=>
        positions.join(', ')+' — '+(retryReasons[key] || 'non tentato')).join(' · ');
      const next=this.cfg.eligible ? 'Verifica i tentativi nel pannello Ritmo.' : 'Nuova verifica automatica entro il limite di ritardo.';
      await this.#finish(r, 'DA INVIARE', 'Mancanti per posizione in elenco: '+details+'. '+next);
      return;
    }
    const missing = r.recipients.filter(x => !sent[x]);
    if (!missing.length) {
      await this.#finish(r, this.cfg.dryRun ? 'SIMULATO' : 'INVIATO', `${this.cfg.dryRun ? 'PROVA: nulla inviato. Simulato' : 'Inviato'} il ${formatLocal(this.now(), tz)} a: ${r.recipients.join('; ')}`);
    } else {
      await this.#finish(r, Object.keys(sent).length ? 'PARZIALE' : 'ERRORE', `Già inviato a: ${Object.keys(sent).join('; ') || 'nessuno'}. NON inviato a: ${missing.map(x => `${x}: ${failed[x] || 'non tentato'}`).join(' | ')}. Per riprovare metti DA INVIARE (solo mancanti, entro il limite di ritardo).`);
    }
  }

  async #claimValid(r, token) {
    const current = this.sheet.readClaim ? await this.sheet.readClaim(r.id,r.row) : await this.sheet.get(r.id);
    if (current) r.row = current.row ?? r.row;
    if (!current || wrongFile(current) || current.pollError || statusOf(current) !== 'IN INVIO' || current.note !== token) return false;
    return current.text === undefined || fingerprint(current, this.cfg.timezone) === fingerprint(r, this.cfg.timezone);
  }
  async #finish(r, status, note) {
    // These results are reached only before transport or after a definite refusal.
    // The edit gate also checks the persisted delivery and decision history.
    const editable=status==='DA INVIARE' || status==='ERRORE';
    const localRetry = status==='DA INVIARE' && !this.cfg.eligible && this.cfg.pollMs;
    const retryCount=localRetry ? Math.min(5,1+((await this.state.get(r.id))?.retryCount||0)) : 0;
    const retryAt=localRetry ? this.now()+Math.max(this.cfg.pollMs,60000*2**(retryCount-1)) : null;
    await this.state.set(r.id, { reservation: null, finalStatus: status, finalNote: note, editable,
      ...(this.cfg.eligible?{}:{retryCount,retryAt}) });
    await this.#writeResult(r, status, note);
  }
  async #changedResult(row, st) {
    const delivered = Object.keys(st?.sent || {});
    const note = 'Riga modificata. Esito riferito alla versione precedente. ' +
      (delivered.length ? (this.cfg.dryRun ? 'Simulato per: ' : 'Già inviato a: ') + delivered.join('; ') + '. ' : '') +
      (st?.inflight ? 'Esito incerto per ' + st.inflight + '. ' : '') +
      'Verifica lo storico e le chat. Usa una nuova riga solo per i mancanti.';
    const saved = await this.#rowWrite(() => this.sheet.update(row.id, {status:'BLOCCATO',note}, row));
    if (!saved) this.writeFailed = true;
    return saved;
  }
  async #writeResult(r, status, note) {
    try {
      const expected = r.scope?.token ? {...r,status:'IN INVIO',note:r.scope.token} : r;
      if (await this.sheet.update(r.id, { status, note }, expected, r.scope) !== false) return;
      const current = await this.sheet.get(r.id);
      if (current && halted(current) && current.note === expected.note && await this.#recordHalt(current)) return;
      if (current && (PENDING.has(statusOf(current)) || statusOf(current)==='IN INVIO') &&
          (current.pollError || wrongFile(current) || fingerprint(current,this.cfg.timezone)!==fingerprint(r,this.cfg.timezone))) {
        await this.#changedResult(current, await this.state.get(r.id));
        return;
      }
    } catch {
      // The journal remains authoritative. Never re-send because a status write failed.
    }
    this.writeFailed = true;
    this.log.warn('Stato non confermato sul foglio. Esito conservato nel registro.');
  }
  async #resolve(label) {
    if (norm(label) === 'me stesso' && this.wa.selfJid) return this.wa.selfJid();
    const direct = directRecipient(label);
    if ((!direct || bareNumber(label)) && !this.rubrica)
      throw Object.assign(Error('Rubrica non disponibile'), {definitelyNotSent:true,code:'CONTACTS_UNAVAILABLE'});
    if (bareNumber(label) && this.rubrica.has(norm(label)))
      throw Error('Nome numerico ambiguo in Rubrica. Rinominalo o specifica il numero internazionale con +.');
    if (!direct && this.rubrica.get(norm(label)) === null) throw new Error('Nome ambiguo in Rubrica. Distingui le voci prima di riprovare.');
    const value = direct ? label : this.rubrica.get(norm(label)) ?? label;
    if (/@(g\.us|s\.whatsapp\.net|lid)$/.test(value)) return value;
    if (looksLikePhone(value) && !(numericName(label) && value === label && !this.rubrica.has(norm(label)))) {
      const digits = normalizePhone(value, this.cfg.defaultCountryCode);
      if (!digits) throw new Error(`numero ${value} non valido o ambiguo, usa + o 00 e il prefisso internazionale`);
      const jid = await this.wa.lookupNumber(digits);
      if (!jid) throw new Error(`il numero ${digits} non risulta su WhatsApp`);
      return jid;
    }
    const groups = await this.wa.findGroups(value);
    if (groups.length === 1) return groups[0].id;
    if (groups.length > 1) throw new Error(`più gruppi si chiamano ${value}: usa l'ID della scheda Gruppi nella Rubrica`);
    throw new Error(`${label} non trovato: aggiungilo alla Rubrica o usa il nome esatto del gruppo`);
  }
}
