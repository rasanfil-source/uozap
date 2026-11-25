import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.js';

try {
  const cfg = loadConfig();
  const missing = [];
  console.log('Ritmo — verifica locale, nessuna connessione agli account');
  console.log(`Modalità: ${cfg.dryRun ? 'PROVA: nessun invio' : 'REALE'}`);
  console.log(`Dati locali: ${cfg.dataDir}`);
  console.log(`Credenziali: ${cfg.keyFile}`);
  if (!cfg.sheetId) missing.push('Link/ID del foglio Google: inserisci SHEET_ID in .env.');
  if (!fs.existsSync(cfg.keyFile)) missing.push('Chiave del service account: salva il JSON nel percorso delle credenziali, senza incollarlo in chat.');
  else {
    const credentials = JSON.parse(fs.readFileSync(cfg.keyFile, 'utf8'));
    if (!credentials.client_email || !credentials.private_key || !credentials.project_id) missing.push('Il JSON non sembra una chiave di service account completa.');
    else {
      console.log(`Condividi il foglio con: ${credentials.client_email} (Editor)`);
      console.log(`Progetto del coordinatore: ${cfg.googleProjectId || credentials.project_id}`);
    }
  }
  if (/(^|[\\/])OneDrive([\\/]|$)/i.test(cfg.dataDir)) missing.push('Sposta DATA_DIR fuori da OneDrive prima dell\'abbinamento.');
  if (/(^|[\\/])OneDrive([\\/]|$)/i.test(cfg.keyFile)) missing.push('Sposta GOOGLE_KEY_FILE fuori da OneDrive prima di salvare la chiave.');
  console.log('WhatsApp: il tuo numero non è necessario per l\'abbinamento via QR.');
  console.log('La presenza/validità di Firestore e dei permessi Google si verifica solo con una prova collegata.');
  if (missing.length) {
    console.log('\nDa completare:');
    for (const item of missing) console.log(`- ${item}`);
    process.exitCode = 2;
  } else console.log('\nConfigurazione locale completa. Procedi con la prova Google in DRY_RUN; l\'accesso reale non è ancora verificato.');
} catch (e) { console.error(`Configurazione non valida: ${e.message}`); process.exitCode = 1; }
