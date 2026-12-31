import {messagesRange} from './sheet-config.mjs';
import { createSign } from 'node:crypto';
import {pollValue} from '../../wa-scheduler/src/poll.js';
let cached;
export function messageRows(values) {
  const [header=[], ...rows]=values;
  return rows.map(v=>v.length<8 ? v : [...v.slice(0,7),pollValue(header[7],v[7],v[5])]);
}
export async function sheetValues(env, range=messagesRange,deadline) {
  const signal=()=>deadline ? AbortSignal.any([deadline,AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000);
  // A single read per check, without loading Baileys or the full Google SDK.
  const now=Date.now();
  if(!cached || !(cached.until>now)) {
    const c=JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
    const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
    const jwt=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:c.client_email,scope:'https://www.googleapis.com/auth/spreadsheets',aud:'https://oauth2.googleapis.com/token',iat:Math.floor(now/1000),exp:Math.floor(now/1000)+3600});
    const signature=createSign('RSA-SHA256').update(jwt).sign(c.private_key,'base64url');
    const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt+'.'+signature}),signal:signal()});
    if(!r.ok) throw new Error('Accesso Google non riuscito');
    const v=await r.json(); if(typeof v.access_token!=='string' || !v.access_token)throw Error('Token Google assente');
    const ttl=Number(v.expires_in);
    cached={token:v.access_token,until:now+(Number.isFinite(ttl) && ttl>0?Math.min(ttl*1000,3_300_000):0)};
  }
  const url=`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env.SHEET_ID)}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`;
  const r=await fetch(url,{headers:{authorization:'Bearer '+cached.token},signal:signal()});
  if(!r.ok) { if(r.status===401) cached=undefined; throw new Error('Lettura Foglio non riuscita'); }
  const values=(await r.json()).values || [];
  return range===messagesRange ? messageRows(values) : values;
}
