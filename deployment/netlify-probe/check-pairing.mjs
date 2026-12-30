import { webVersion } from '../../wa-scheduler/src/web-version.js';
import { restoreBaileysAuth } from './baileys-auth.mjs';

export function pairingHealth(status) {
  if (status === 'paired-reconnect-required') {
    return {status, message:'Abbinamento salvato. Verifica il collegamento WhatsApp.'};
  }
  if (status !== 'connected' && status !== 'restored') throw new Error('Esito del collegamento sconosciuto');
  return {status:'connected', message:'Connessione WhatsApp verificata', connectedAt:Date.now()};
}

// The caller owns the session lock and must deliver QR codes through a private channel.
// This probe performs no message operations.
// Only an explicit pairing may start with empty credentials. Stage changes in
// memory under the existing session lock until WhatsApp confirms an identity.
export async function pairDevice({store, onQr, ...options}) {
  if (typeof onQr !== 'function') throw Error('QR channel required');
  let candidate;
  const staging = { restore: async () => null, persist: async value => { candidate = value; } };
  const result = await checkPairing({...options, store:staging, onQr});
  if (!candidate?.creds?.me?.id) throw Error('No paired WhatsApp identity');
  await store.persist(candidate);
  return result;
}

export async function checkPairing({ runtime, store, logger, onQr, timeoutMs = 90_000 }) {
  const { makeWASocket, initAuthCreds, proto } = runtime;
  const auth = await restoreBaileysAuth({ store, initAuthCreds, proto });
  const hasIdentity = () => Boolean(auth.state.creds.me?.id || auth.state.creds.registered);
  const wasRegistered = hasIdentity();
  if (!onQr && !wasRegistered) throw new Error('No paired WhatsApp identity');
  const version = await webVersion(runtime);
  let socket;
  let timer, finished = false;
  try {
    return await new Promise((resolve, reject) => {
      socket = makeWASocket({
        version,
        auth: auth.state,
        logger,
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        markOnlineOnConnect: false,
      });
      timer = setTimeout(() => reject(new Error('WhatsApp connection timed out')), timeoutMs);
      socket.ev.on('creds.update', changes => {
        auth.saveCreds(changes).catch(reject);
      });
      socket.ev.on('connection.update', update => {
        if (finished) return;
        if (update.qr) {
          if (!onQr || wasRegistered) {
            reject(new Error('Unexpected WhatsApp pairing request'));
            return;
          }
          Promise.resolve().then(() => onQr(update.qr)).catch(reject);
        }
        if (update.connection === 'open') {
          auth.saveCreds({}).then(() => resolve({ status: wasRegistered ? 'restored' : 'connected' }), reject);
        }
        if (update.connection === 'close') {
          const code = update.lastDisconnect?.error?.output?.statusCode;
          auth.flush().then(() => {
            if (code === runtime.DisconnectReason?.restartRequired && hasIdentity()) {
              resolve({ status: 'paired-reconnect-required' });
            } else {
              reject(new Error('WhatsApp connection closed' + (code ? ' (' + code + ')' : '')));
            }
          }, reject);
        }
      });
    });
  } finally {
    finished = true;
    clearTimeout(timer);
    try {
      socket?.end(undefined);
    } finally {
      await auth.flush();
    }
  }
}
