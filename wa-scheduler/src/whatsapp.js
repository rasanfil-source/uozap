import { sendConfirmed } from './ack.js';
import { webVersion } from './web-version.js';
import fs from 'node:fs';
import path from 'node:path';
import { norm, sleep } from './util.js';

async function loadRuntime() {
  const [baileys, pino, qr] = await Promise.all([import('@whiskeysockets/baileys'), import('pino'), import('qrcode-terminal')]);
  return { ...baileys, makeWASocket: baileys.default, logger: pino.default({ level: 'warn' }), qrcode: qr.default };
}
const notSent = message => Object.assign(new Error(message), { definitelyNotSent: true, retryConnection: true });

const GROUPS_TTL_MS = 24 * 3600 * 1000; // l'elenco gruppi si rilegge al massimo una volta al giorno...
const GROUPS_MIN_REFRESH_MS = 10 * 60 * 1000; // ...o se un nome non si trova, ma mai più di una volta ogni 10 minuti
const SEND_TIMEOUT_MS = 60_000;

/**
 * Esito INCERTO: la richiesta di invio è partita ma non sappiamo se WhatsApp l'ha accettata
 * (timeout, connessione caduta a metà). Il messaggio potrebbe essere arrivato: mai rinviarlo in automatico.
 */
export class UncertainSendError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UncertainSendError';
  }
}

/** Adattatore verso WhatsApp (Baileys). */
export class WhatsApp {
  constructor(cfg, log, dependencies = {}) {
    this.cfg = cfg;
    this.dependencies = dependencies;
    this.setTimer = dependencies.setTimeout || setTimeout;
    this.clearTimer = dependencies.clearTimeout || clearTimeout;
    this.now = dependencies.now || Date.now;
    this.sleep = dependencies.sleep || sleep;
    this.closed = false;
    this.metadata = new Map();
    this.log = log;
    this.authDir = path.join(cfg.dataDir, 'auth');
    this.authBackupDir = path.join(cfg.dataDir, 'auth-backup');
    this.groupsFile = path.join(cfg.dataDir, 'groups.json');
    this.sock = null;
    this.ready = false;
    this.registered = false; // abbinamento già fatto?
    this.downSince = this.now();
    this.backupTimer = null;
    this.reconnectTimer = null;
    this.backoff = 0;
    this.waiters = [];
    this.onFatal = null; // callback(motivo): sessione scollegata o sostituita
    this.onGroups = null; // callback(gruppi): elenco appena scaricato da WhatsApp
    this.numberCache = new Map();
    this.groupsCache = this.#loadGroups();
    this.pairingRequested = false;
  }

  #loadGroups() {
    try {
      const cache = JSON.parse(fs.readFileSync(this.groupsFile, 'utf8'));
      if (typeof cache?.account !== 'string' || !cache.account || !Number.isFinite(cache.fetchedAt)
          || !Array.isArray(cache.groups) || !cache.groups.every(g => typeof g?.id === 'string' && typeof g.subject === 'string')) return null;
      return cache;
    } catch {
      return null;
    }
  }

  async connect() {
    fs.mkdirSync(this.authDir, { recursive: true, mode: 0o700 });
    await this.#open();
  }

  async #open() {
    if (this.closed) return;
    this.runtime ||= this.dependencies.runtime || await loadRuntime();
    const { useMultiFileAuthState, makeWASocket, Browsers, logger } = this.runtime;
    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
    const version = await webVersion(this.runtime);
    if (this.closed) return;
    const sock = makeWASocket({
      version,
      auth: state,
      logger,
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false, // il telefono continua a ricevere le notifiche normalmente
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      cachedGroupMetadata: async jid => {
        const hit = this.metadata.get(jid);
        return hit && this.now() - hit.at < GROUPS_TTL_MS ? hit.data : undefined;
      },
    });
    this.sock = sock;
    this.ready = false;
    this.registered = Boolean(state.creds?.registered || state.creds?.me?.id);
    this.pairingRequested = false;
    sock.ev.on('creds.update', () => { Promise.resolve().then(saveCreds).catch(e => this.onFatal?.(`Credenziali non salvabili: ${e.message}`)); });
    sock.ev.on('connection.update', u => { this.#onUpdate(u, sock).catch(e => this.log.error(`Evento di connessione: ${e.message}`)); });
    sock.ev.on('groups.upsert', () => { if (sock===this.sock) this.groupsCache=null; });
    sock.ev.on('group-participants.update', update => {
      if (sock!==this.sock) return;
      this.metadata.delete(update.id);
      if (['add','remove'].includes(update.action)) this.groupsCache=null;
    });
    sock.ev.on('groups.update', updates => {
      if (sock !== this.sock) return;
      for (const update of updates) {
        this.metadata.delete(update.id);
        if (update.subject !== undefined) this.groupsCache = null;
      }
    });
  }

  async #onUpdate(u, sock) {
    if (this.closed || sock !== this.sock) return;
    const { DisconnectReason, qrcode } = this.runtime;
    const { connection, lastDisconnect, qr } = u;

    if (qr) {
      if (this.cfg.pairingNumber) {
        if (!this.pairingRequested) {
          this.pairingRequested = true;
          try {
            const code = await sock.requestPairingCode(this.cfg.pairingNumber);
            this.log.info(`CODICE DI ABBINAMENTO: ${code}`);
            this.log.info('Sul telefono: WhatsApp > Impostazioni > Dispositivi collegati > Collega un dispositivo > "Collega con numero di telefono" e digita il codice.');
          } catch (e) {
            this.pairingRequested = false;
            this.log.error(`Richiesta codice di abbinamento fallita: ${e.message}`);
          }
        }
      } else {
        this.log.info('Scansiona il QR con WhatsApp > Impostazioni > Dispositivi collegati > Collega un dispositivo:');
        qrcode.generate(qr, { small: true });
      }
    }

    if (connection === 'open') {
      const account = sock.user?.id && this.runtime.jidNormalizedUser?.(sock.user.id);
      if (!account || account !== this.account) {
        this.numberCache.clear();
        this.metadata.clear();
        if (!account || this.groupsCache?.account !== account) this.groupsCache = null;
      }
      // A reconnect may have missed a rename or a second group with the same name.
      this.groupsVerified = false;
      this.account = account;
      this.ready = true;
      this.registered = true;
      this.backoff = 0;
      this.downSince = null;
      this.log.info('WhatsApp collegato.');
      for (const w of this.waiters.splice(0)) w(true);
      this.#scheduleAuthBackup();
    }

    if (connection === 'close') {
      this.ready = false;
      this.downSince ??= this.now();
      this.clearTimer(this.backupTimer);
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        this.onFatal?.('Il dispositivo è stato scollegato da WhatsApp. Cancella la cartella data/auth e abbina di nuovo.');
        return;
      }
      if (code === DisconnectReason.connectionReplaced) {
        this.onFatal?.('Sessione sostituita da un altro programma con lo stesso abbinamento (hai lanciato due copie?).');
        return;
      }
      const delay = code === DisconnectReason.restartRequired ? 500 : this.#nextDelay();
      this.log.warn(`Connessione WhatsApp chiusa (codice ${code ?? '?'}), riprovo tra ${Math.round(delay / 1000)} s.`);
      this.#scheduleReconnect(delay);
    }
  }

  #nextDelay() {
    return Math.min(1000 * 2 ** this.backoff++, 60_000);
  }

  /** Se la riapertura fallisce con un'eccezione, pianifica un altro tentativo (mai restare fermi in silenzio). */
  #scheduleReconnect(delay) {
    if (this.closed) return;
    this.clearTimer(this.reconnectTimer);
    this.reconnectTimer = this.setTimer(async () => {
      try {
        await this.#open();
      } catch (e) {
        const next = this.#nextDelay();
        this.log.error(`Riconnessione fallita (${e.message}), nuovo tentativo tra ${Math.round(next / 1000)} s.`);
        this.#scheduleReconnect(next);
      }
    }, delay);
  }

  /** Da quanti ms WhatsApp è scollegato (0 se collegato o se l'abbinamento non è ancora stato fatto). */
  downForMs() {
    if (this.ready || !this.registered || this.downSince === null) return 0;
    return this.now() - this.downSince;
  }

  /** Copia di sicurezza dell'abbinamento, fatta quando la connessione è stabile da un minuto. */
  #scheduleAuthBackup() {
    this.clearTimer(this.backupTimer);
    this.backupTimer = this.setTimer(() => {
      try {
        fs.cpSync(this.authDir, this.authBackupDir, { recursive: true, force: true });
      } catch (e) {
        this.log.warn(`Copia di sicurezza dell'abbinamento non riuscita: ${e.message}`);
      }
    }, 60_000);
    this.backupTimer.unref?.();
  }

  isReady() {
    return this.ready;
  }

  waitReady(ms) {
    if (this.ready) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = v => {
        this.clearTimer(t);
        this.waiters = this.waiters.filter(w => w !== done);
        resolve(v);
      };
      const t = this.setTimer(() => done(false), ms);
      this.waiters.push(done);
    });
  }

  async selfJid() {
    if (!this.ready || !this.account) throw notSent('Identità WhatsApp non disponibile');
    return this.account;
  }

  /** Numero (solo cifre con prefisso) -> jid, oppure null se non è su WhatsApp. */
  async lookupNumber(digits) {
    if (this.numberCache.has(digits)) return this.numberCache.get(digits);
    const res = await this.sock.onWhatsApp(digits);
    const jid = res?.[0]?.exists ? res[0].jid : null;
    if (jid) this.numberCache.set(digits, jid);
    return jid;
  }

  /** Elenco gruppi [{id, subject}] (con cache su disco: l'elenco con i membri è una richiesta pesante). */
  async listGroups({ force = false } = {}) {
    const c = this.groupsCache;
    const age = this.now() - (c?.fetchedAt ?? 0);
    if (c && age >= 0 && age < (force ? GROUPS_MIN_REFRESH_MS : GROUPS_TTL_MS)) return c.groups;
    const sock=this.sock;
    if (!sock || !this.ready) throw notSent('WhatsApp scollegato');
    const map = await sock.groupFetchAllParticipating();
    if (sock!==this.sock || !this.ready) throw notSent('Connessione cambiata durante la verifica dei gruppi');
    this.groupsVerified = true;
    for (const g of Object.values(map)) this.metadata.set(g.id, { at: this.now(), data: g });
    const groups = Object.values(map).map((g) => ({ id: g.id, subject: g.subject }));
    this.groupsCache = { account: this.account, fetchedAt: this.now(), groups };
    try {
      fs.writeFileSync(this.groupsFile, JSON.stringify(this.groupsCache));
    } catch {
      /* non grave */
    }
    this.log.info(`Elenco gruppi aggiornato (${groups.length}).`);
    this.onGroups?.(groups);
    return groups;
  }

  /** Cerca gruppi per nome esatto (senza distinguere maiuscole). */
  async findGroups(name) {
    const n = norm(name);
    const match = (list) => list.filter((g) => norm(g.subject) === n);
    // Never use a disk snapshot alone to choose a recipient after reconnect.
    if (!this.groupsVerified) this.groupsCache=null;
    const found=match(await this.listGroups());
    return found.length ? found : match(await this.listGroups({force:true}));
  }

  async sendText(jid, text) {
    return this.#sendPayload(jid, { text });
  }

  async sendPoll(jid, poll) {
    return this.#sendPayload(jid, { poll });
  }

  async #sendPayload(jid, payload) {
    if (!this.ready || this.closed) throw notSent('WhatsApp non collegato');
    const sock = this.sock;
    const typingMs = this.dependencies.typingDelayMs || 0;
    try {
      // Presenza facoltativa: non deve bloccare il worker.
      Promise.resolve(sock.sendPresenceUpdate('composing', jid)).catch(() => {});
    } catch {
      /* non essenziale */
    }
    if (typingMs) await this.sleep(typingMs);
    if (!this.ready || this.closed || sock !== this.sock) throw notSent('WhatsApp non collegato o sessione cambiata prima dell\'invio');

    // Da qui in poi ogni errore è INCERTO: la richiesta può essere arrivata a WhatsApp anche senza conferma.
    try {
      await sendConfirmed(sock, this.runtime.generateMessageIDV2(sock.user?.id), jid, payload, {
        timeoutMs: this.dependencies.sendTimeoutMs || SEND_TIMEOUT_MS,
        setTimer: this.setTimer, clearTimer: this.clearTimer
      });
    } catch (e) {
      throw Object.assign(new UncertainSendError(e.message), {ackError:e.ackError});
    }
    try {
      Promise.resolve(sock.sendPresenceUpdate('paused', jid)).catch(() => {});
    } catch {
      /* non essenziale */
    }
  }

  async close() {
    this.closed = true;
    this.ready = false;
    this.clearTimer(this.reconnectTimer);
    this.clearTimer(this.backupTimer);
    for (const done of this.waiters.splice(0)) done(false);
    try {
      this.sock?.end?.(undefined);
    } catch {
      /* ignora */
    }
  }
}

/** Modalità di prova (DRY_RUN=true): non si collega a WhatsApp, scrive solo nel log. */
export class DryRunWhatsApp {
  async selfJid() {
    return 'prova-me@s.whatsapp.net';
  }
  constructor(cfg, log) {
    this.log = log;
    this.onFatal = null;
    this.onGroups = null;
  }
  async connect() {
    this.log.warn('MODALITÀ PROVA (DRY_RUN): nessun messaggio verrà davvero inviato.');
  }
  isReady() {
    return true;
  }
  async waitReady() {
    return true;
  }
  async lookupNumber(d) {
    return `${d}@s.whatsapp.net`;
  }
  async findGroups(name) {
    return [{ id: `prova-${norm(name)}@g.us`, subject: name }];
  }
  async listGroups() {
    return [];
  }
  async sendText(jid, text) {
    this.log.info(`[PROVA] invierei a ${jid}:`, JSON.stringify(text.length > 80 ? text.slice(0, 80) + '…' : text));
  }
  async sendPoll(jid, poll) {
    this.log.info(`[PROVA] simulazione sondaggio per ${jid}`, poll.name);
  }
  downForMs() {
    return 0;
  }
  async close() {}
}
