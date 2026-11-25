import { getStore } from '@netlify/blobs';
import { createSessionStore } from '../../session-store.mjs';

export default async function (request) {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const blobs = getStore({ name: 'ritmo-synthetic-test', consistency: 'strong' });
  const session = createSessionStore({
    storage: {
      read: (id) => blobs.get(id),
      write: (id, record) => blobs.set(id, record, { onlyIfNew: true }),
    },
    // Public fixture key, used exclusively with synthetic data.
    key: Buffer.alloc(32, 42),
    sessionId: 'fixture-v1',
    bufferJSON: {},
  });
  const saved = await session.restore();
  if (saved) return Response.json({ status: 'restored', ...saved });
  await session.persist({ marker: crypto.randomUUID() });
  return Response.json({ status: 'saved', ...await session.restore() });
}
