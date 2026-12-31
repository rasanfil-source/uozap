import path from 'node:path';
import { loadConfig, requireSheet } from './config.js';
import { acquireLock } from './lock.js';
import { GoogleSheet } from './sheet.js';
import { Coordinator, installationId } from './coordinator.js';
import { State, atomicJson } from './state.js';

async function main() {
  const cfg = loadConfig(); requireSheet(cfg);
  const release = acquireLock(path.join(cfg.dataDir, 'worker-lock.sqlite'));
  try {
    new State(path.join(cfg.dataDir, 'state.json'));
    const sheet = new GoogleSheet(cfg, console);
    const guard = new Coordinator({ request: options => sheet.request(options), projectId: sheet.projectId, sheetId: cfg.sheetId,
      ownerId: installationId(cfg.dataDir), database: cfg.firestoreDatabase });
    const unlock=acquireLock(path.join(cfg.dataDir,'dashboard-write.sqlite'));
    try {
      await guard.assert();
      // Keep the marker if the response to the conditional release is lost.
      atomicJson(path.join(cfg.dataDir, 'retired.json'), { at: Date.now(), sheetId: cfg.sheetId });
      await guard.release();
    } finally { unlock(); }
    console.log('Installazione disattivata e foglio liberato. Conserva e trasferisci data/ prima di avviare la destinazione.');
  } finally { release(); }
}
main().catch(e => { console.error(e.message); process.exit(1); });
