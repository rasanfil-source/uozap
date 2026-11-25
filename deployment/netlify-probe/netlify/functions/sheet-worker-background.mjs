import { getStore } from '@netlify/blobs';
import { BufferJSON } from '@whiskeysockets/baileys';
import { authorize, pairingStore } from '../../pairing-access.mjs';
import { cloudWhatsApp } from '../../cloud-whatsapp.mjs';
import { runSheetTick } from '../../run-sheet-tick.mjs';

export default async function (request, context) {
  if (request.method !== 'POST' || !authorize(request, context)) {
    return new Response(null, { status: 404 });
  }
  const options = { consistency: 'strong', region: 'eu-central-1' };
  try {
    const { key } = pairingStore(getStore);
    await runSheetTick({
      env: process.env,
      selfTest: new URL(request.url).searchParams.get('mode') === 'self-test',
      key,
      bufferJSON: BufferJSON,
      openWhatsApp: cloudWhatsApp,
      blobs: getStore({ name: 'your-google-project-session', ...options }),
      journal: getStore({ name: 'ritmo-message-journal', ...options }),
    });
  } catch {
    console.error('Elaborazione in background non completata');
    return new Response(null, { status: 500 });
  }
  return new Response(null, { status: 204 });
}
