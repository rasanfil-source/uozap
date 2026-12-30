import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class PersistenceError extends Error {
  constructor(message, cause) { super(message, { cause }); this.fatal = true; }
}

export function atomicJson(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  let fd;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fd = fs.openSync(tmp, 'wx', 0o600);
    fs.writeFileSync(fd, JSON.stringify(data, null, 2));
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(tmp, file);
    if (process.platform !== 'win32') {
      const dir = fs.openSync(path.dirname(file), 'r');
      try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
    }
  } catch (cause) {
    if (fd !== undefined) fs.closeSync(fd);
    try { fs.unlinkSync(tmp); } catch { /* non creato */ }
    throw new PersistenceError(`Registro non salvabile: ${file}. Invii sospesi.`, cause);
  }
}

export class State {
  constructor(file) {
    this.file = file;
    try {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!this.data || Array.isArray(this.data) || typeof this.data !== 'object' ||
          Object.values(this.data).some(v => !v || typeof v !== 'object' || Array.isArray(v) ||
            (v.decisions !== undefined && !Array.isArray(v.decisions)) ||
            ['inflight','inflightJid','finalStatus','decisionCode'].some(k => v[k] != null && typeof v[k] !== 'string') ||
            (v.reservation != null && (typeof v.reservation.token !== 'string' || typeof v.reservation.dryRun !== 'boolean')) ||
            ['sent','jids','labels'].some(key => v[key] !== undefined && (!v[key] || typeof v[key] !== 'object' || Array.isArray(v[key]))))) throw new Error('Formato non valido');
    } catch (cause) {
      if (cause.code === 'ENOENT') this.data = Object.create(null);
      else throw new PersistenceError(`Registro illeggibile: ${file}. Ripristina un backup; il file non viene cancellato.`, cause);
    }
  }
  get(id) { return Object.hasOwn(this.data, id) ? structuredClone(this.data[id]) : undefined; }
  set(id, patch) {
    const next = { ...this.data, [id]: { ...(this.get(id) || {}), ...structuredClone(patch), updatedAt: Date.now() } };
    atomicJson(this.file, next);
    this.data = next;
  }
}
