import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// The storage adapter only sees encrypted bytes. Keep the key in the runtime's secret store.
export function sessionEnvelope(key, sessionId) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error('A 32-byte session key is required');
  }
  const context = Buffer.from('ritmo:session:v1:' + sessionId);
  return {
    seal(bytes) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      cipher.setAAD(context);
      const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
    },
    open(encoded) {
      const envelope = Buffer.from(encoded, 'base64');
      if (envelope.length < 28) throw new Error('Invalid session envelope');
      const decipher = createDecipheriv('aes-256-gcm', key, envelope.subarray(0, 12));
      decipher.setAAD(context);
      decipher.setAuthTag(envelope.subarray(12, 28));
      return Buffer.concat([decipher.update(envelope.subarray(28)), decipher.final()]);
    },
  };
}
