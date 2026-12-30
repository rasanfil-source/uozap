import { webVersion } from '../../wa-scheduler/src/web-version.js';
import pino from 'pino';
import * as runtime from '@whiskeysockets/baileys';
import { norm } from '../../wa-scheduler/src/util.js';
import { restoreBaileysAuth } from './baileys-auth.mjs';

// The caller holds the same lock used by pairing. Open the socket on first use.
export function cloudWhatsApp(store, cache, publishGroups) {
  let socket, auth, connection;
  let ready = false;
  async function connect() {
    auth = await restoreBaileysAuth({ store, ...runtime });
    if (!auth.state.creds.me?.id) throw new Error('Abbinamento mancante');
    const version = await webVersion(runtime);
    socket = runtime.makeWASocket({ version, auth: auth.state, logger: pino({ level: 'silent' }),
      markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
      connectTimeoutMs: 15000, defaultQueryTimeoutMs: 15000 });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Connessione WhatsApp scaduta')), 20000);
      socket.ev.on('creds.update', changes => auth.saveCreds(changes).catch(() => {
        ready = false;
        socket.end(new Error('Salvataggio sessione fallito'));
      }));
      socket.ev.on('connection.update', update => {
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
  async function connected() { await (connection ??= connect()); return ready; }
  async function requireConnection() {
    if (!(await connected())) throw Object.assign(new Error('WhatsApp scollegato'), { definitelyNotSent: true });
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
      let record = await cache.get('groups');
      if (!record || Date.now() - record.fetchedAt >= 86400000) {
        await requireConnection();
        const groups = Object.values(await socket.groupFetchAllParticipating())
          .map(({ id, subject }) => ({ id, subject }));
        record = { groups, fetchedAt: Date.now() };
        await publishGroups(groups);
        await cache.set('groups', record);
      }
      return record.groups.filter(group => norm(group.subject) === norm(name));
    },
    async sendText(jid, text, attachment) {
      if (!ready) throw Object.assign(new Error('WhatsApp scollegato'), { definitelyNotSent: true });
      let timer;
      try {
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Conferma WhatsApp scaduta')), 20000);
        });
        const message = !attachment ? { text } : attachment.type.startsWith('image/')
          ? { image: attachment.buffer, mimetype: attachment.type, caption: text }
          : { document: attachment.buffer, mimetype: attachment.type, fileName: attachment.name, caption: text };
        const result = await Promise.race([socket.sendMessage(jid, message), timeout]);
        if (!result?.key?.id) throw new Error('Conferma WhatsApp assente');
      } finally { clearTimeout(timer); }
    },
    async sendPoll(jid, poll) {
      if (!ready) throw Object.assign(new Error('WhatsApp scollegato'), { definitelyNotSent: true });
      let timer;
      try {
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Conferma WhatsApp scaduta')), 20000);
        });
        const result = await Promise.race([socket.sendMessage(jid, { poll }), timeout]);
        if (!result?.key?.id) throw new Error('Conferma WhatsApp assente');
      } finally { clearTimeout(timer); }
    },
    async close() { try { socket?.end(); } finally { await auth?.flush(); } },
  };
}
