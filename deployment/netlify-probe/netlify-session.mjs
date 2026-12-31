import {sessionLeaseMs} from './timing.mjs';
import { randomUUID } from 'node:crypto';
import { createSessionStore } from './session-store.mjs';

export async function withNetlifySession({ blobs, key, sessionId, bufferJSON, leaseMs }, run) {
  const lockId = 'locks/' + sessionId;
  const owner = randomUUID();
  // Only callers on a platform with a hard 15-minute termination may enable this
  // 20-minute lease. Unknown legacy locks remain blocked for manual review.
  if(!Number.isSafeInteger(leaseMs) || leaseMs < sessionLeaseMs || !Number.isSafeInteger(Date.now()+leaseMs)) throw new Error('Unsafe session lease');
  const lock=JSON.stringify({owner,expiresAt:Date.now()+leaseMs});
  let claim = await blobs.set(lockId, lock, { onlyIfNew: true });
  if(!claim.modified) {
    const existing=await blobs.getWithMetadata(lockId,{consistency:'strong'});
    let previous; try {previous=JSON.parse(existing?.data);} catch {}
    if(existing?.etag && typeof previous?.owner==='string' && previous.owner && Number.isSafeInteger(previous.expiresAt) && previous.expiresAt>0 && previous.expiresAt < Date.now()) claim=await blobs.set(lockId,lock,{onlyIfMatch:existing.etag});
  }
  if (!claim.modified) throw Object.assign(new Error('Session already in use'),{code:'SESSION_BUSY'});
  const assertOwner=async()=>{if(await blobs.get(lockId,{consistency:'strong'})!==lock) throw Object.assign(new Error('Session ownership lost'),{fatal:true});};

  // Legacy locks without an expiry require manual review. Leased invocations
  // check ownership before each persisted session update.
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
