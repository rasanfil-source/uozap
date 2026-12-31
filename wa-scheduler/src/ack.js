// Baileys 7.0.0-rc14 returns a local key before the server replies.
// A matching, positive server ACK means acceptance, not delivery or reading.
const event = 'CB:ack,class:message';

export async function sendConfirmed(sock, id, jid, payload, {
  timeoutMs, setTimer = setTimeout, clearTimer = clearTimeout
}) {
  if (typeof id !== 'string' || !id || !sock.ws?.on || !sock.ws.off ||
      !sock.ev?.on || !sock.ev.off) throw Error('Conferma WhatsApp non disponibile');
  let timer, onAck, onClose, onConnection, onUpdate;
  try {
    await new Promise((resolve, reject) => {
      let accepted = false, returned = false;
      const finish = () => { if (accepted && returned) resolve(); };
      const refuse = code => {
        const reason = /^\d{3}$/.test(String(code)) ? String(code) : 'NACK';
        reject(Object.assign(Error('Invio rifiutato da WhatsApp (' + reason + ')'), {ackError:reason}));
      };
      onAck = node => {
        if (node?.attrs?.id !== id) return;
        if (node.attrs.error != null) return refuse(node.attrs.error);
        accepted = true;
        finish();
      };
      onUpdate = updates => {
        if (!Array.isArray(updates)) return;
        // Baileys may emit the high-level error before our raw ACK listener runs.
        const failed = updates.find(x => x?.key?.id === id &&
          x.key.fromMe !== false && x.update?.status === 0);
        if (failed) refuse(failed.update.messageStubParameters?.[0]);
      };
      onClose = () => reject(Error('Connessione chiusa prima della conferma WhatsApp'));
      onConnection = update => { if (update?.connection === 'close') onClose(); };
      sock.ws.on(event, onAck);
      sock.ws.on('close', onClose);
      sock.ev.on('connection.update', onConnection);
      sock.ev.on('messages.update', onUpdate);
      timer = setTimer(() => reject(Error('Conferma WhatsApp scaduta')), timeoutMs);
      // The timeout covers both operations, including an unresolved sendMessage.
      Promise.resolve(sock.sendMessage(jid, payload, {messageId:id})).then(result => {
        if (result?.key?.id !== id) return reject(Error('Conferma WhatsApp assente o ID incoerente'));
        returned = true;
        finish();
      }, reject);
    });
    return id;
  } finally {
    clearTimer(timer);
    sock.ws.off(event, onAck);
    sock.ws.off('close', onClose);
    sock.ev.off('connection.update', onConnection);
    sock.ev.off('messages.update', onUpdate);
  }
}
