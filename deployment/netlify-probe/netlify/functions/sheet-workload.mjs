import { asyncWorkloadFn } from '@netlify/async-workloads';
import { getStore } from '@netlify/blobs';
import { BufferJSON } from '@whiskeysockets/baileys';
import { pairingStore } from '../../pairing-access.mjs';
import { cloudWhatsApp } from '../../cloud-whatsapp.mjs';
import { runSheetTick } from '../../run-sheet-tick.mjs';

export const asyncWorkloadConfig = { events: ['ritmo.sheet.tick'] };

export default asyncWorkloadFn(async () => {
  const options = { consistency: 'strong', region: 'eu-central-1' };
  try {
    const { key } = pairingStore(getStore);
    await runSheetTick({
      env: process.env, key, bufferJSON: BufferJSON, openWhatsApp: cloudWhatsApp,
      blobs: getStore({ name: 'your-google-project-session', ...options }),
      journal: getStore({ name: 'ritmo-message-journal', ...options }),
    });
  } catch {
    throw new Error('Elaborazione Ritmo in background non completata');
  }
});
