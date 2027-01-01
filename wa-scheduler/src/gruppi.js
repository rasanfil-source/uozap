// Uso: npm run gruppi   (fermare prima il servizio principale: due copie con lo stesso abbinamento si disturbano)
import path from 'node:path';
import fs from 'node:fs';
import { loadConfig, requireSheet } from './config.js';
import { acquireLock } from './lock.js';
import { GoogleSheet } from './sheet.js';
import { formatLocal, makeLogger } from './util.js';
import { WhatsApp } from './whatsapp.js';
import { Coordinator, installationId } from './coordinator.js';

const cfg = loadConfig();
const log = makeLogger(cfg.timezone);
try {
  if(cfg.dryRun) log.warn('Il comando gruppi apre WhatsApp e aggiorna la scheda Gruppi anche in prova. Nessun messaggio sarà inviato.');
  requireSheet(cfg);
  acquireLock(path.join(cfg.dataDir, 'worker-lock.sqlite'));
  if (fs.existsSync(path.join(cfg.dataDir, 'retired.json'))) throw new Error('Installazione disattivata per migrazione.');
} catch (e) {
  log.error(e.message);
  process.exit(1);
}

const sheet = new GoogleSheet(cfg, log);
const guard = new Coordinator({ request: options => sheet.request(options), projectId: sheet.projectId, sheetId: cfg.sheetId, ownerId: installationId(cfg.dataDir), database: cfg.firestoreDatabase });
await guard.acquire();
const wa = new WhatsApp(cfg, log);
wa.onFatal = (m) => {
  log.error(m);
  process.exit(78);
};
await wa.connect();
if (!(await wa.waitReady(5 * 60_000))) {
  log.error('Non sono riuscito a collegarmi a WhatsApp.');
  await wa.close();
  process.exit(1);
}
const groups = await wa.listGroups({ force: true });
const list = [...groups].sort((a, b) => a.subject.localeCompare(b.subject, 'it'));
for (const g of list) console.log(`${g.subject}\t${g.id}`);

try {
  await sheet.ensureTabs();
  const changed=await sheet.writeGroups(groups, formatLocal(Date.now(), cfg.timezone));
  log.info(`Scheda "${cfg.tabs.groups}" ${changed ? 'aggiornata' : 'invariata'} (${groups.length} gruppi).`);
} catch (e) {
  log.warn(`Scheda Gruppi non aggiornata: ${e.message}`);
}
await wa.close();
process.exit(0);
