// Un solo identificatore per richiesta, anche se il browser ritrasmette il POST.
export function addKey(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
}
// Keep a request key across an uncertain response and a manual retry in this tab.
// No message contents, names or phone numbers are stored.
const pendingKey='ritmo-app-pending';
const claims=new Map();
let pending;
try {
  const saved=JSON.parse(sessionStorage.getItem(pendingKey));
  for(const entry of Array.isArray(saved)?saved:[saved]){
    if(/^[a-f0-9]{64}$/.test(entry?.signature) && /^[a-f0-9]{32}$/.test(entry?.key))
      claims.set(entry.signature,entry);
  }
} catch {}
function persist(){
  try {
    if(claims.size)sessionStorage.setItem(pendingKey,JSON.stringify([...claims.values()]));
    else sessionStorage.removeItem(pendingKey);
  } catch {}
}
async function keyFor({settingsVersion, ...payload}){
  const bytes=new TextEncoder().encode(JSON.stringify(payload));
  const signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join('');
  pending=claims.get(signature)??{signature,key:addKey()};
  claims.set(signature,pending);
  persist();
  return pending.key;
}
function forget(key){
  if(!key)return;
  for(const [signature,entry] of claims)if(entry.key===key)claims.delete(signature);
  if(pending?.key===key)pending=undefined;
  persist();
}
// Only a deliberate, distinct submission can supersede an ambiguous append.
export function newAfterReview(rows){
  if(!pending)return false;
  const found=rows.some(row=>String(row[5]??'').trim().replace(/^(file-|poll-)/,'').replace(/-sim$/,'').replaceAll('-','')===pending.key);
  if(found)return false;
  if(!confirm('La richiesta precedente potrebbe ancora comparire nel foglio. Hai verificato che manca e vuoi preparare una NUOVA richiesta con rischio di duplicazione?'))return false;
  forget(pending.key);
  return true;
}
export async function request(payload, previous) {
  const version=!payload && Array.isArray(previous?.rows) && /^[a-f0-9]{64}$/.test(previous.rowsVersion) ? previous.rowsVersion : null;
  const key=payload?.action==='add'?await keyFor(payload):null;
  const abort = new AbortController();
  const timeout = setTimeout(()=>abort.abort(),35000);
  try {
    const res = await fetch('/.netlify/functions/ritmo-api',{
      method: payload?'POST':'GET', credentials:'same-origin', mode:'same-origin',
      cache:'no-store', redirect:'error', signal:abort.signal,
      headers:{'x-ritmo-view':'app',...(version?{'x-ritmo-rows':version}:{}),...(key?{'x-ritmo-add':key}:{}),...(payload?{'content-type':'application/json'}:{})},
      ...(payload ? {body:JSON.stringify(payload)} : {})
    });
    if([401,403,404].includes(res.status)) throw new Error('login');
    if(res.status===400 && key){forget(key);throw new Error('rejected');}
    if(res.status===409){
      const conflict=await res.json().catch(()=>({}));
      if(conflict?.code==='NOT_APPENDED')throw new Error('notSaved');
      if(conflict?.code==='LIST_CHANGED')throw new Error('revision');
      throw new Error(conflict?.code==='DUPLICATE_REQUEST'?'duplicate':'conflict');
    }
    if(!res.ok || !res.headers.get('content-type')?.includes('application/json')) throw new Error('unavailable');
    const data = await res.json();
    if(payload?.action==='directory'){
      if(!Array.isArray(data?.names)||!data.names.every(n=>typeof n==='string'))throw Error('invalid');
      return data.names;
    }
    if(payload?.action==='catalog'){
      if(!Array.isArray(data?.catalog)||data.catalog.some(c=>typeof c.name!=='string'||!Number.isInteger(c.count)||c.count<1||c.count>256||!/^[a-f0-9]{64}$/.test(c.revision)))throw new Error('invalid');
      const excluded=Array.isArray(data.excluded)?data.excluded.filter(x=>typeof x==='string'):[];
      return {items:data.catalog,excluded};
    }
    if(payload) {
      if(data?.ok!==true) throw new Error('unknown');
      forget(key);
      return {alarmOk:data.alarmOk!==false};
    }
    if(data?.rowsUnchanged===true){
      if(!version || version!==data.rowsVersion)throw Error('invalid');
      data.rows=previous.rows;
    }
    if(!Array.isArray(data?.rows) || !data.rows.every(Array.isArray) ||
       typeof data.settings?.paused!=='boolean' || typeof data.settings?.dryRun!=='boolean') throw new Error('invalid');
    // Il QR di abbinamento appartiene solo al pannello amministrativo.
    const {settings,clock,health,rows,sheetId} = data;
    if(data.sheetError)throw new Error('sheet');
    return {settings,rowsVersion:data.rowsVersion,settingsVersion:data.settingsVersion,clock,health,rows,sheetId,alarm:data.alarm,economy:data.economy,
      hasLists:Number.isInteger(data.listSheet)||Boolean(data.lists?.length)};
  } finally { clearTimeout(timeout); }
}
