import { createHash } from 'node:crypto';
import { sessionEnvelope } from './session-envelope.mjs';

// The scheduler holds the session lock for the complete tick.
export function createBlobJournal({ blobs, key, dryRun, exclusiveTick=false }) {
  // Private to a single worker while it owns the session. Cache only durable
  // snapshots and never expose mutable references to callers.
  const cache = new Map();
  const metrics = {reads:0, writes:0, cached:0, bytesWritten:0, errors:0};
  function remember(id,row) {
    if (!exclusiveTick) return;
    if (!cache.has(id) && cache.size>=64) cache.delete(cache.keys().next().value);
    cache.set(id,row);
  }
  const prefix = dryRun ? 'simulation/' : 'live/';
  const idFor = (rowId) => prefix + createHash('sha256').update(rowId).digest('hex');
  async function read(id) {
    const envelope = sessionEnvelope(key, 'journal:' + id);
    if (cache.has(id)) {
      metrics.cached++;
      return cache.get(id);
    }
    metrics.reads++;
    const stored = await blobs.get(id, { consistency: 'strong' });
    if (stored === null) { remember(id,undefined); return undefined; }
    const row = JSON.parse(envelope.open(stored).toString('utf8'));
    if (row === null || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid journal record');
    remember(id,row);
    return row;
  }
  return {
    metrics,
    async get(rowId) {
      try { return structuredClone(await read(idFor(rowId))); }
      catch (error) { metrics.errors++; throw error; }
    },
    async set(rowId, patch) {
      const id = idFor(rowId);
      try {
        const data = { ...await read(id), ...patch, updatedAt: Date.now() };
        const envelope = sessionEnvelope(key, 'journal:' + id);
        const json = JSON.stringify(data);
        const value = envelope.seal(Buffer.from(json));
        metrics.writes++;
        const result = await blobs.set(id, value);
        if (!result.modified) throw new Error('Journal update was not stored');
        metrics.bytesWritten+=Buffer.byteLength(value);
        if (exclusiveTick) remember(id,JSON.parse(json));
      } catch (cause) {
        cache.delete(id); // a lost reply may hide a successful write
        metrics.errors++;
        throw Object.assign(new Error('Registro remoto non salvabile. Invii sospesi.', { cause }), { fatal: true });
      }
    },
  };
}
