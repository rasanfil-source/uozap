import { sendConfirmed } from '../../wa-scheduler/src/ack.js';
import { webVersion } from '../../wa-scheduler/src/web-version.js';
import pino from 'pino';
import * as runtime from '@whiskeysockets/baileys';
import { norm } from '../../wa-scheduler/src/util.js';
import { restoreBaileysAuth } from './baileys-auth.mjs';

// The caller holds the same lock used by pairing. Open the socket on first use.
export function cloudWhatsApp(store, publishGroups) {
  let socket, auth, connection, directory;
  let ready = false, closed = false;
  async function connect() {
    auth = await restoreBaileysAuth({ store, ...runtime });
    if (!auth.state.creds.me?.id) throw new Error('Abbinamento mancante');
    const version = await webVersion(runtime);
    socket = runtime.makeWASocket({ version, auth: auth.state, logger: pino({ level: 'silent' }),
      markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
      connectTimeoutMs: 15000, defaultQueryTimeoutMs: 15000 });
    for (const event of ['groups.update','groups.upsert','group-participants.update'])
      socket.ev.on(event, () => { directory = undefined; });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Connessione WhatsApp scaduta')), 20000);
      socket.ev.on('creds.update', changes => auth.saveCreds(changes).catch(() => {
        ready = false;
        socket.end(new Error('Salvataggio sessione fallito'));
      }));
      socket.ev.on('connection.update', update => {
        if (closed) return;
        if (update.connection === 'open') { clearTimeout(timer); ready = true; resolve(); }
        if (update.connection === 'close' || update.qr) {
          clearTimeout(timer); ready = false;
          const code = update.lastDisconnect?.error?.output?.statusCode;
          reject(new Error(update.qr ? 'Unexpected WhatsApp pairing request' :
            Number.isInteger(code) ? 'WhatsApp connection closed (' + code + ')' : 'WhatsApp scollegato'));
        }
      });
    });
  }
  async function connected() { if (closed) return false; await (connection ??= connect()); return ready; }
  async function requireConnection() {
    if (!(await connected())) throw Object.assign(new Error('WhatsApp scollegato'), { definitelyNotSent: true });
  }
  async function send(jid, message) {
    if (!ready) throw Object.assign(new Error('WhatsApp scollegato'), { definitelyNotSent: true });
    try {
      await sendConfirmed(socket, runtime.generateMessageIDV2(socket.user?.id), jid, message, {timeoutMs:20000});
    } catch (error) {
      // Never propagate a transport error as a known pre-send failure.
      throw Object.assign(Error(error.message), {ackError:error.ackError});
    }
  }
  return {
    isReady: () => true,
    prepare: requireConnection,
    waitReady: connected,
    async selfJid() {
      await requireConnection();
      return runtime.jidNormalizedUser(auth.state.creds.me.id);
    },
    async lookupNumber(digits) {
      await requireConnection();
      const [result] = await socket.onWhatsApp(digits) || [];
      return result?.exists ? result.jid : null;
    },
    async findGroups(name) {
      await requireConnection();
      // Cache only within this connection. The journal may contain yesterday's names.
      if (!directory || Date.now() - directory.at >= 60000) {
        const groups = Object.values(await socket.groupFetchAllParticipating())
          .map(({ id, subject }) => ({ id, subject }));
        directory = { groups, at: Date.now() };
        try { await publishGroups(groups); }
        catch { console.warn('Ritmo: scheda Gruppi non aggiornata'); }
      }
      if (!directory) throw Object.assign(Error('Elenco gruppi cambiato durante la sincronizzazione'),{definitelyNotSent:true});
      return directory.groups.filter(group => norm(group.subject) === norm(name));
    },
    sendText(jid, text, attachment) {
      const message = !attachment ? { text } : attachment.type.startsWith('image/')
        ? { image: attachment.buffer, mimetype: attachment.type, caption: text }
        : { document: attachment.buffer, mimetype: attachment.type, fileName: attachment.name, caption: text };
      return send(jid, message);
    },
    sendPoll(jid, poll) { return send(jid, { poll }); },
    async close() { closed = true; ready = false; try { socket?.end(); } finally { await auth?.flush(); } },
  };
}
