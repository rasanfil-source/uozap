import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { State, atomicJson, PersistenceError } from './state.js';

export const digest = value => crypto.createHash('sha256').update(value).digest('hex');
export function installationId(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const identityFile = path.join(dataDir, 'installation.json');
  let identity;
  try {
    identity = JSON.parse(fs.readFileSync(identityFile, 'utf8'));
    if (typeof identity.id !== 'string' || !/^[a-f0-9-]{36}$/.test(identity.id)) throw new Error('Identità non valida');
    for (const file of ['state.json', 'state.dryrun.json']) {
      if (!fs.existsSync(path.join(dataDir, file))) throw new PersistenceError(`Manca ${file}: ripristina data/ dal backup.`, null);
      new State(path.join(dataDir, file));
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    for (const file of ['state.json', 'state.dryrun.json']) {
      const state = new State(path.join(dataDir, file));
      if (!fs.existsSync(state.file)) atomicJson(state.file, state.data);
    }
    identity = { id: crypto.randomUUID() };
    atomicJson(identityFile, identity);
  }
  let machine;
  try { machine = fs.readFileSync('/etc/machine-id', 'utf8').trim(); } catch { machine = `${os.hostname()}:${os.platform()}`; }
  return digest(`${machine}\n${fs.realpathSync(dataDir)}\n${identity.id}`);
}
const code = e => Number(e?.response?.status ?? e?.status ?? e?.code);

// Assegnazione persistente: un secondo server non subentra durante un'interruzione di rete.
export class Coordinator {
  constructor({ request, projectId, sheetId, ownerId, database = '(default)' }) {
    if (!projectId) throw new Error('Manca il progetto Google del coordinatore Firestore.');
    this.request = request;
    this.ownerId = ownerId;
    this.url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(database)}/documents/wa_scheduler_owners/${digest(sheetId)}`;
  }
  async read() {
    try { return (await this.request({ url: this.url, method: 'GET', timeout: 15000, retry: false })).data; }
    catch (e) { if (code(e) === 404) return null; throw e; }
  }
  async acquire() {
    try {
      await this.request({ url: this.url, method: 'PATCH', params: { 'currentDocument.exists': false },
        data: { fields: { owner: { stringValue: this.ownerId }, host: { stringValue: os.hostname() } } }, timeout: 15000, retry: false });
    } catch (e) {
      const existing = await this.read();
      if (existing?.fields?.owner?.stringValue !== this.ownerId) throw new Error('Il foglio è assegnato a un\'altra installazione, oppure Firestore non è configurato. Nessun invio consentito.', { cause: e });
    }
    await this.assert();
  }
  async assert() {
    const doc = await this.read();
    if (doc?.fields?.owner?.stringValue !== this.ownerId) {
      const error = new Error('Assegnazione del foglio assente o cambiata: invii bloccati.'); error.fatal = true; throw error;
    }
  }
  async release() {
    const doc = await this.read();
    if (!doc) return;
    if (doc.fields?.owner?.stringValue !== this.ownerId) throw new Error('Può liberare il foglio solo l\'installazione proprietaria.');
    await this.request({ url: this.url, method: 'DELETE', params: { 'currentDocument.updateTime': doc.updateTime }, timeout: 15000, retry: false });
  }
}
