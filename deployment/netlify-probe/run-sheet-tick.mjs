import { maxLateMs } from './timing.mjs';
import { Scheduler } from '../../wa-scheduler/src/scheduler.js';
import { GoogleSheet } from '../../wa-scheduler/src/sheet.js';
import { DryRunWhatsApp } from '../../wa-scheduler/src/whatsapp.js';
import { createBlobJournal } from './blob-journal.mjs';
import { withNetlifySession } from './netlify-session.mjs';

// Scheduler messages can include names, numbers and text. Keep them off provider logs.
const privateLog = {
  info() {}, warn() {}, error() {},
  sheetWrite(stage, status) { console.warn('Ritmo: scrittura foglio', stage, status); },
};

export async function runSheetTick({ eligible, env, blobs, journal, key, bufferJSON, openWhatsApp, attachments, canContinue, selfTest = false, leaseMs, maxRunMs }) {
  if (!env.SHEET_ID || !env.GOOGLE_SERVICE_ACCOUNT_JSON) throw new Error('Configurazione Fogli incompleta');
  const cfg = {
    sheetId: env.SHEET_ID,
    tabs: { messages: 'Messaggi', contacts: 'Rubrica', groups: 'Gruppi' },
    timezone: 'Europe/Rome', defaultCountryCode: '39', maxLateMs,
    delayMinMs: 3000, delayMaxMs: 8000, dryRun: !selfTest && env.DRY_RUN !== 'false',
    eligible, reportClaimFailures: true, continueAfterTimeBudget: Boolean(maxRunMs),
  };
  const sheet = new GoogleSheet(cfg, privateLog, {
    credentialsJson: env.GOOGLE_SERVICE_ACCOUNT_JSON, sheetsOnly: true,
  });
  const readMessages = sheet.readMessages.bind(sheet);
  sheet.readMessages = async () => {
    const result = await readMessages();
    const rows = result.rows.filter(row => selfTest
      ? row.id === 'ritmo-collaudo-reale-01' && row.to === 'Collaudo personale Ritmo'
        && row.text === 'Prova Ritmo: invio programmato riuscito'
      : row.id !== 'ritmo-collaudo-reale-01');
    return { ...result, rows };
  };
  if (selfTest) sheet.readRubrica = async () => new Map();
  return withNetlifySession({ blobs, key, sessionId: 'ritmo', bufferJSON, leaseMs }, async store => {
    const state = createBlobJournal({ blobs: journal, key, dryRun: cfg.dryRun });
    const wa = cfg.dryRun ? new DryRunWhatsApp(cfg, privateLog) :
      await openWhatsApp(store, state, groups => sheet.writeGroups(groups, new Date().toISOString()));
    if (attachments) wa.loadAttachment = attachments.load;
    if (selfTest) wa.findGroups = async () => [{ id: await wa.selfJid() }];
    else if(!cfg.dryRun) {
      const findGroups=wa.findGroups.bind(wa);
      wa.findGroups=async name=>name.trim().toLowerCase()==='me stesso'?[{id:await wa.selfJid()}]:findGroups(name);
    }
    const scheduler=new Scheduler({sheet,wa,state,cfg,log:privateLog,guard:{assert:store.assertOwner,canContinue}});
    const stop=maxRunMs?setTimeout(()=>{scheduler.stopping=true;},maxRunMs):undefined;
    try {
      await scheduler.tick();
    } finally {
      clearTimeout(stop);
      await wa.close();
    }
  });
}
