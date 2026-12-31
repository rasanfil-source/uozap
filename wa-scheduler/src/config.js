import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function num(env, key, fallback) {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${key} deve essere un numero positivo (trovato "${raw}")`);
  return n;
}

export function loadConfig(env = process.env) {
  const defaultCountryCode = (env.DEFAULT_COUNTRY_CODE ?? '39').trim().replace(/^\+/, '');
  if (!/^[1-9]\d{0,2}$/.test(defaultCountryCode)) throw Error('DEFAULT_COUNTRY_CODE deve contenere da 1 a 3 cifre, senza zero iniziale');
  const cfg = {
    root,
    dataDir: path.resolve(root, env.DATA_DIR || 'data'),
    sheetId: (env.SHEET_ID || '').trim(),
    keyFile: path.resolve(root, env.GOOGLE_KEY_FILE || 'secrets/service-account.json'),
    tabs: {
      messages: env.TAB_MESSAGGI || 'Messaggi',
      contacts: env.TAB_RUBRICA || 'Rubrica',
      groups: env.TAB_GRUPPI || 'Gruppi',
    },
    timezone: env.TIMEZONE || 'Europe/Rome',
    pollMs: num(env, 'POLL_SECONDS', 30) * 1000,
    maxLateMs: num(env, 'MAX_LATE_MINUTES', 120) * 60_000,
    delayMinMs: num(env, 'DELAY_MIN_SECONDS', 3) * 1000,
    delayMaxMs: num(env, 'DELAY_MAX_SECONDS', 8) * 1000,
    defaultCountryCode,
    pairingNumber: (env.WA_PAIRING_NUMBER || '').replace(/\D/g, '') || null,
    // Prudenza: se DRY_RUN non è impostato, il programma NON invia nulla. Per l'invio reale serve DRY_RUN=false esplicito.
    dryRun: env.DRY_RUN !== 'false',
    googleProjectId: (env.GOOGLE_PROJECT_ID || '').trim(),
    firestoreDatabase: env.FIRESTORE_DATABASE || '(default)',
    uiPort: num(env, 'UI_PORT', 3000),
    // Se WhatsApp resta scollegato così a lungo (e l'abbinamento esiste), il programma esce e systemd lo riavvia.
    maxDownMs: num(env, 'MAX_DOWN_MINUTES', 10) * 60_000,
  };

  try {
    new Intl.DateTimeFormat('en', { timeZone: cfg.timezone });
  } catch {
    throw new Error(`TIMEZONE non valido: "${cfg.timezone}" (esempio: Europe/Rome)`);
  }
  if (cfg.googleProjectId==='your-google-project') throw Error('Lascia GOOGLE_PROJECT_ID vuoto o indica il progetto Firestore effettivo.');
  if (cfg.maxDownMs <= 0) throw new Error('MAX_DOWN_MINUTES deve essere maggiore di zero');
  if (env.WA_PAIRING_NUMBER?.trim() && !cfg.pairingNumber) throw new Error('WA_PAIRING_NUMBER senza cifre');
  if (cfg.delayMaxMs < cfg.delayMinMs) throw new Error('DELAY_MAX_SECONDS deve essere >= DELAY_MIN_SECONDS');
  if (cfg.pollMs < 10_000) throw new Error('POLL_SECONDS minimo: 10');
  if (!Number.isInteger(cfg.uiPort) || cfg.uiPort < 1024 || cfg.uiPort > 65535) throw new Error('UI_PORT deve essere un intero tra 1024 e 65535');
  return cfg;
}

export function requireSheet(cfg) {
  if (!cfg.sheetId) throw new Error('Manca SHEET_ID nel file .env (è la parte lunga dell\'indirizzo del foglio Google)');
}
