import { getStore } from '@netlify/blobs';
import QRCode from 'qrcode';
import { authorize, pairingStore } from '../../pairing-access.mjs';

export default async function (request, context) {
  const headers = { 'cache-control': 'no-store' };
  if (request.method !== 'GET' || !authorize(request, context)) return new Response(null, { status: 404, headers });
  const { notices, seal } = pairingStore(getStore);
  const record = await notices.get('current');
  if (!record) return Response.json({ status: 'waiting' }, { headers });
  const notice = JSON.parse(seal.open(record).toString('utf8'));
  if (notice.qr && notice.expiresAt <= Date.now()) {
    return Response.json({ status: 'awaiting-refresh' }, { headers });
  }
  const { status, qr } = notice;
  return Response.json({ status, image: qr ? await QRCode.toDataURL(qr, { width: 360 }) : null }, { headers });
}
