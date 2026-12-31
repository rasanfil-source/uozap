import path from 'node:path';
import fs from 'node:fs';
import { loadConfig, requireSheet } from './config.js';
import { acquireLock } from './lock.js';
import { Scheduler } from './scheduler.js';
import { GoogleSheet } from './sheet.js';
import { State, atomicJson } from './state.js';
import { Coordinator, installationId } from './coordinator.js';
import { formatLocal, makeLogger, sleep } from './util.js';
import { DryRunWhatsApp, WhatsApp } from './whatsapp.js';

async function main() {
  const cfg = loadConfig();
  const log = makeLogger(cfg.timezone);

  let sheet;
  try {
    requireSheet(cfg);
    acquireLock(path.join(cfg.dataDir, 'worker-lock.sqlite'));
    if (fs.existsSync(path.join(cfg.dataDir, 'retired.json'))) { const e = new Error('Installazione disattivata per migrazione: leggi README.'); e.fatal = true; throw e; }
    sheet = new GoogleSheet(cfg, log);
  } catch (e) {
    log.error(e.message);
    process.exit(e.fatal ? 78 : 1);
  }

  // In prova (DRY_RUN) registro degli invii separato da quello reale: le simulazioni non influenzano mai gli invii veri.
  const state = new State(path.join(cfg.dataDir, cfg.dryRun ? 'state.dryrun.json' : 'state.json'));
  const guard = new Coordinator({ request: options => sheet.request(options), projectId: sheet.projectId,
    sheetId: cfg.sheetId, ownerId: installationId(cfg.dataDir), database: cfg.firestoreDatabase });
  await guard.acquire();
  const wa = cfg.dryRun ? new DryRunWhatsApp(cfg, log) : new WhatsApp(cfg, log);
  const scheduler = new Scheduler({ sheet, wa, state, cfg, log, guard });

  if (cfg.dryRun) {
    log.warn('=== MODALITÀ PROVA: NESSUN messaggio verrà inviato. Gli stati nel foglio saranno "SIMULATO". ===');
    log.warn('Per l\'invio reale imposta DRY_RUN=false nel file .env e riavvia.');
  } else {
    log.warn('=== MODALITÀ REALE: i messaggi vengono inviati su WhatsApp. ===');
  }

  let stopping = false, heartbeat, lastCompleted;
  function report() {
    atomicJson(path.join(cfg.dataDir, 'runtime.json'), {
      updatedAt: Date.now(), lastCompleted, dryRun: cfg.dryRun, ready: wa.isReady(), stopping
    });
  }
  async function shutdown(signal, code = 0) {
    if (stopping) return;
    stopping = true;
    clearInterval(heartbeat);
    scheduler.stopping = true;
    try { report(); } catch { log.warn('Arresto non registrato.'); }
    log.info(`${signal}: mi fermo (finisco l'invio in corso)...`);
    const t0 = Date.now();
    while (scheduler.running && Date.now() - t0 < 80_000) await sleep(500);
    await wa.close();
    process.exit(code);
  }
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  wa.onFatal = (reason) => {
    log.error(reason);
    void shutdown('WhatsApp', 78); // 78 = non riavviare automaticamente (vedi il file .service)
  };
  wa.onGroups = (groups) => {
    sheet.writeGroups(groups, formatLocal(Date.now(), cfg.timezone)).catch((e) => log.warn(`Scheda Gruppi non aggiornata: ${e.message}`));
  };

  try {
    await sheet.ensureTabs();
  } catch (e) {
    log.error(`Non riesco ad aprire il foglio Google: ${e.message}`);
    log.error('Controlla SHEET_ID, il file della chiave e che il foglio sia condiviso (Editor) con l\'email del service account.');
    process.exit(1);
  }

  await wa.connect();
  heartbeat = setInterval(() => {
    try { report(); } catch { log.warn('Segnale di attività non salvato.'); }
  }, 30000);
  heartbeat.unref();
  log.info(`Avviato. Controllo il foglio ogni ${cfg.pollMs / 1000} s (fuso ${cfg.timezone}).`);

  // Guardiano: se WhatsApp resta scollegato troppo a lungo (e l'abbinamento esiste), esce con errore e systemd riavvia il programma.
  setInterval(() => {
    if (stopping) return;
    const down = wa.downForMs();
    if (down > cfg.maxDownMs) {
      log.error(`WhatsApp scollegato da ${Math.round(down / 60000)} minuti: esco per farmi riavviare.`);
      void shutdown('Disconnessione', 1);
    }
  }, 30_000).unref();

  // Dopo il collegamento, scarica (una volta al giorno al massimo) l'elenco dei gruppi per la scheda "Gruppi".
  if (!cfg.dryRun) {
    (async () => {
      if (await wa.waitReady(10 * 60_000)) {
        await sleep(5000);
        await wa.listGroups().catch((e) => log.warn(`Elenco gruppi non scaricato: ${e.message}`));
      }
    })();
  }

  while (!stopping) {
    try {
      await scheduler.tick();
      lastCompleted = Date.now();
      report();
    } catch (e) {
      log.error(`Errore nel ciclo: ${e.message}`);
      if (e.fatal) { await wa.close(); process.exit(78); }
    }
    await sleep(cfg.pollMs);
  }
}
main().catch(e => { console.error(e.message); process.exit(e.fatal ? 78 : 1); });
