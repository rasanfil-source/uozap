import { sessionEnvelope } from './session-envelope.mjs';

// Supply Baileys BufferJSON to retain binary key material across executions.
// The caller must hold the exclusive session lock throughout a socket run.
export function createSessionStore({ storage, key, sessionId, bufferJSON }) {
  const envelope = sessionEnvelope(key, sessionId);
  return {
    async restore() {
      const record = await storage.read(sessionId);
      if (record === null) return null;
      return JSON.parse(envelope.open(record).toString('utf8'), bufferJSON.reviver);
    },
    async persist(state) {
      const bytes = Buffer.from(JSON.stringify(state, bufferJSON.replacer), 'utf8');
      await storage.write(sessionId, envelope.seal(bytes));
    },
  };
}
