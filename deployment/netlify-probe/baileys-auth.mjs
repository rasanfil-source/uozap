// A caller must hold an exclusive session lock before restoring or updating auth.
export async function restoreBaileysAuth({ store, initAuthCreds, proto }) {
  const snapshot = await store.restore() ?? { creds: initAuthCreds(), keys: {} };
  const { creds, keys } = snapshot;
  let pending = Promise.resolve();

  // Coalesce only updates waiting for the same write. No timer or early ack.
  let batch;
  function update(mutate) {
    if (!batch) {
      const group = batch = [];
      pending = pending.then(async () => {
        batch = undefined;
        for (const apply of group) apply();
        await store.persist(snapshot);
      });
    }
    batch.push(mutate);
    return pending;
  }

  return {
    state: {
      creds,
      keys: {
        async get(type, ids) {
          await pending;
          const result = Object.create(null);
          for (const id of ids) {
            const value = keys[type]?.[id];
            if (value == null) continue;
            result[id] = type === 'app-state-sync-key'
              ? proto.Message.AppStateSyncKeyData.fromObject(value)
              : value;
          }
          return result;
        },
        set(changes) {
          return update(() => {
            for (const [type, entries] of Object.entries(changes)) {
              const bucket = keys[type] ??= Object.create(null);
              for (const [id, value] of Object.entries(entries)) {
                if (value == null) delete bucket[id];
                else bucket[id] = value;
              }
            }
          });
        },
      },
    },
    saveCreds(changes) {
      return update(() => Object.assign(creds, changes));
    },
    flush() {
      return pending;
    },
  };
}
