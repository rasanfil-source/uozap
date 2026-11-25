import { getStore } from '@netlify/blobs';
import * as runtime from '@whiskeysockets/baileys';
import pino from 'pino';
import { checkPairing } from '../../check-pairing.mjs';
import { withNetlifySession } from '../../netlify-session.mjs';
import { authorize, pairingStore } from '../../pairing-access.mjs';

export default async function (request, context) {
  if (!authorize(request, context) || request.method !== 'POST') return new Response(null, { status: 404 });
  const mode = new URL(request.url).searchParams.get('mode');
  if (mode !== 'pair' && mode !== 'restore') return new Response(null, { status: 400 });
  const blobs = getStore({ name: 'your-google-project-session', consistency: 'strong', region: 'eu-central-1' });
  const { notices, seal, key } = pairingStore(getStore);
  const publish = (status, qr) => notices.set('current', seal.seal(Buffer.from(JSON.stringify({
    status, qr, expiresAt: Date.now() + 25_000,
  }))));
  try {
    await withNetlifySession({ blobs, key, sessionId: 'ritmo', bufferJSON: runtime.BufferJSON }, async (store) => {
      try {
        await publish('connecting');
        const result = await checkPairing({
          runtime, store, logger: pino({ level: 'silent' }),
          onQr: mode === 'pair' ? (qr) => publish('scan', qr) : undefined,
          timeoutMs: mode === 'pair' ? 90_000 : 20_000,
        });
        await publish(result.status);
      } catch (error) {
        await publish('failed');
        throw error;
      }
    });
  } catch {
    // QR codes, credentials and upstream error payloads must not enter function logs.
    return new Response(null, { status: 409 });
  }
  return new Response(null, { status: 204 });
}
