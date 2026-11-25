import { sessionEnvelope } from './session-envelope.mjs';

export function authorize(request, context) {
  const owner = process.env.RITMO_OWNER_EMAIL?.trim().toLowerCase();
  if (!owner || context?.user?.email?.toLowerCase() !== owner) return false;
  return request.method !== 'POST'
    || Boolean(process.env.RITMO_PANEL_ORIGIN
      && request.headers.get('origin') === process.env.RITMO_PANEL_ORIGIN);
}

export function pairingStore(getStore) {
  const encoded = process.env.RITMO_SESSION_KEY;
  if (!encoded || !/^[a-f0-9]{64}$/.test(encoded)) throw new Error('Missing session encryption key');
  const key = Buffer.from(encoded, 'hex');
  return {
    key,
    notices: getStore({ name: 'ritmo-pairing-notices', consistency: 'strong', region: 'eu-central-1' }),
    seal: sessionEnvelope(key, 'pairing-notice'),
  };
}
