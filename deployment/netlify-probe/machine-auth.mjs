import { createHmac, timingSafeEqual } from 'node:crypto';
const digest = (key, method, path, stamp, body) => createHmac('sha256', key)
  .update([method, path, stamp, body].join('\n')).digest('hex');
export function signedHeaders(key, method, path, body = '', now = Date.now()) {
  if (!/^[a-f0-9]{64}$/.test(key || '')) throw new Error('Chiave del worker assente');
  const stamp=String(now);
  return {'content-type':'application/json','x-ritmo-time':stamp,'x-ritmo-signature':digest(key,method,path,stamp,body)};
}
export function verifyMachine(request, body, key, now=Date.now()) {
  const stamp=request.headers.get('x-ritmo-time'), signature=request.headers.get('x-ritmo-signature');
  if(!/^[a-f0-9]{64}$/.test(key||'') || !/^\d{13}$/.test(stamp||'') || Math.abs(now-Number(stamp))>90_000 || !/^[a-f0-9]{64}$/.test(signature||'')) return false;
  const url=new URL(request.url);
  const expected=digest(key,request.method,url.pathname+url.search,stamp,body);
  return timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(signature,'hex'));
}
export async function engineRequest(base, key, path, data, deadline) {
  if(!/^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(base||'')) throw new Error('URL del worker non valida');
  const body=data===undefined?'':JSON.stringify(data), method=data===undefined?'GET':'POST';
  const timeout=AbortSignal.timeout(20_000);
  return fetch(base+path,{method,headers:signedHeaders(key,method,path,body),body:body||undefined,signal:deadline ? AbortSignal.any([deadline,timeout]) : timeout,redirect:'error'});
}
