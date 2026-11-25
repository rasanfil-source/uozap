import { randomUUID } from 'node:crypto';
import { createSessionStore } from './session-store.mjs';

export async function withNetlifySession({ blobs, key, sessionId, bufferJSON, leaseMs }, run) {
  const lockId = 'locks/' + sessionId;
  const owner = randomUUID();
  // Only callers on a platform with a hard 15-minute termination may enable this
  // 20-minute lease. Unknown legacy locks remain blocked for manual review.
  if(leaseMs !== undefined && leaseMs < 1_200_000) throw new Error('Unsafe session lease');
  const lock=leaseMs?JSON.stringify({owner,expiresAt:Date.now()+leaseMs}):owner;
  let claim = await blobs.set(lockId, lock, { onlyIfNew: true });
  if(!claim.modified && leaseMs) {
    const existing=await blobs.getWithMetadata(lockId,{consistency:'strong'});
    let previous; try {previous=JSON.parse(existing?.data);} catch {}
    if(existing?.etag && previous?.expiresAt && previous.expiresAt < Date.now()) claim=await blobs.set(lockId,lock,{onlyIfMatch:existing.etag});
  }
  if (!claim.modified) throw Object.assign(new Error('Session already in use'),{code:'SESSION_BUSY'});
  const assertOwner=async()=>{if(await blobs.get(lockId,{consistency:'strong'})!==lock) throw Object.assign(new Error('Session ownership lost'),{fatal:true});};

  // No automatic expiry: a slow invocation must never overlap its successor.
  // A terminated invocation may leave a lock for an operator to investigate.
  const stateId = 'sessions/' + sessionId;
  try {
    const store = createSessionStore({
      key,
      sessionId,
      bufferJSON,
      storage: {
        read: () => blobs.get(stateId, { consistency: 'strong' }),
        write: async (_id, record) => {
          await assertOwner();
          const result = await blobs.set(stateId, record);
          if (!result.modified) throw new Error('Session update was not stored');
        },
      },
    });
    store.assertOwner=assertOwner;
    return await run(store);
  } finally {
    if (await blobs.get(lockId, { consistency: 'strong' }) === lock) {
      await blobs.delete(lockId);
    }
  }
}
