import { sessionEnvelope } from './session-envelope.mjs';

export const MAX_FORM_BYTES = 5_650_000;
const MAX_FILE_BYTES = 4_000_000;
const allowed = new Set(['image/jpeg', 'image/png', 'application/pdf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);

export function validateAttachment(file) {
  if (!file || !allowed.has(file.type) || typeof file.name !== 'string'
    || !file.name.trim() || file.name.length > 180 || /[\\/\x00-\x1f]/.test(file.name)
    || typeof file.base64 !== 'string' || file.base64.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) {
    throw new Error('Allegato non valido');
  }
  const buffer = Buffer.from(file.base64, 'base64');
  if (!buffer.length || buffer.length > MAX_FILE_BYTES || buffer.toString('base64') !== file.base64) {
    throw new Error('Allegato non valido');
  }
  return { name: file.name, type: file.type, base64: file.base64 };
}

export function attachmentStore(blobs, key) {
  return {
    async save(id, file) {
      const encrypted = sessionEnvelope(key, id).seal(Buffer.from(JSON.stringify(validateAttachment(file))));
      if (!(await blobs.set(id, encrypted, { onlyIfNew: true })).modified) throw new Error('Allegato già presente');
      console.info('Ritmo archivio', {attachmentsAdded:1, encryptedBytes:Buffer.byteLength(encrypted)});
    },
    async ensure(id, file) {
      // A conditional write may have succeeded even if its response was lost.
      try { await this.save(id, file); }
      catch (error) {
        const saved = await this.load(id);
        if (saved.name !== file.name || saved.type !== file.type ||
            !saved.buffer.equals(Buffer.from(file.base64,'base64'))) throw error;
      }
    },
    async load(id) {
      const encrypted = await blobs.get(id);
      if (!encrypted) throw new Error('Allegato mancante');
      const file = validateAttachment(JSON.parse(sessionEnvelope(key, id).open(encrypted).toString()));
      return { name: file.name, type: file.type, buffer: Buffer.from(file.base64, 'base64') };
    },
  };
}
