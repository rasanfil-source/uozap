import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Lock del kernel tramite SQLite: niente cancellazione di file o interpretazione di PID.
export function acquireLock(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  try { db.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE'); }
  catch (cause) { db.close(); throw new Error('Un\'altra copia è già in esecuzione sulla stessa cartella dati.', { cause }); }
  let closed = false;
  const release = () => {
    if (closed) return;
    closed = true;
    db.close();
    process.off('exit', release);
  };
  process.on('exit', release);
  return release;
}
