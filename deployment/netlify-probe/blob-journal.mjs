import { createHash } from 'node:crypto';
import { sessionEnvelope } from './session-envelope.mjs';

// The scheduler holds the session lock for the complete tick.
export function createBlobJournal({ blobs, key, dryRun }) {
  const prefix = dryRun ? 'simulation/' : 'live/';
  const idFor = (rowId) => prefix + createHash('sha256').update(rowId).digest('hex');
  async function read(id) {
    const envelope = sessionEnvelope(key, 'journal:' + id);
    const stored = await blobs.get(id, { consistency: 'strong' });
    if (stored === null) return undefined;
    const row = JSON.parse(envelope.open(stored).toString('utf8'));
    if (row === null || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid journal record');
    return row;
  }
  return {
    get: (rowId) => read(idFor(rowId)),
    async set(rowId, patch) {
      const id = idFor(rowId);
      try {
        const data = { ...await read(id), ...patch, updatedAt: Date.now() };
        const envelope = sessionEnvelope(key, 'journal:' + id);
        const result = await blobs.set(id, envelope.seal(Buffer.from(JSON.stringify(data))));
        if (!result.modified) throw new Error('Journal update was not stored');
      } catch (cause) {
        throw Object.assign(new Error('Registro remoto non salvabile. Invii sospesi.', { cause }), { fatal: true });
      }
    },
  };
}
