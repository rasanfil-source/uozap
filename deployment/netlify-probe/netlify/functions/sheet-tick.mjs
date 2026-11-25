import { getStore } from '@netlify/blobs';
import { BufferJSON } from '@whiskeysockets/baileys';
import { runSheetTick } from '../../run-sheet-tick.mjs';
import { pairingStore } from '../../pairing-access.mjs';
import { cloudWhatsApp } from '../../cloud-whatsapp.mjs';
import { AsyncWorkloadsClient } from '@netlify/async-workloads';

export const config = { schedule: '* * * * *' };

export default async function () {
  if (process.env.RITMO_ASYNC_TICKS === 'true') {
    const { sendStatus } = await new AsyncWorkloadsClient().send('ritmo.sheet.tick');
    if (sendStatus !== 'succeeded') throw new Error('Evento Ritmo non accettato');
    return;
  }
  if (process.env.DRY_RUN === 'false') throw new Error('Invio reale richiede il worker in background');
  const options = { consistency: 'strong', region: 'eu-central-1' };
  const { key } = pairingStore(getStore);
  try {
    await runSheetTick({
      env: process.env, key, bufferJSON: BufferJSON, openWhatsApp: cloudWhatsApp,
      blobs: getStore({ name: 'your-google-project-session', ...options }),
      journal: getStore({ name: 'ritmo-message-journal', ...options }),
    });
  } catch {
    throw new Error('Elaborazione del foglio non completata');
  }
}
