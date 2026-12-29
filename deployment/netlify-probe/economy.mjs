import {randomUUID,createHash} from 'node:crypto';
import {pendingRows} from './pending-work.mjs';
const minute=60000, name='automatic-v1';
export function diagnosis(e,stage){
  if(e?.code==='SHEET_CLAIM')return 'PRENOTAZIONE_FOGLIO';
  const msg=String(e?.message||'');
  if(e?.code==='SESSION_BUSY'||msg==='Session already in use')return 'SESSIONE_OCCUPATA';
  if(/Abbinamento mancante|WhatsApp scollegato/.test(msg))return 'WHATSAPP_SCOLLEGATO';
  if(/WhatsApp scaduta/.test(msg))return 'TIMEOUT_WHATSAPP';
  if(/Google|Foglio/.test(msg)||[401,403,429].includes(e?.response?.status))return 'GOOGLE';
  if(e?.name==='TimeoutError')return 'TIMEOUT';
  return stage;
}
export async function snapshot(db){
  const record=await db.getWithMetadata(name,{type:'json',consistency:'strong'});
  if(record && !record.etag)throw Error('Versione assente');
  return {state:record?.data||{},save:async next=>
    (await db.setJSON(name,next,record?{onlyIfMatch:record.etag}:{onlyIfNew:true})).modified};
}
export function summary(s){
  const {reason,stop=false,next=0,failures=0,phase,at,elapsed=0}=s;
  return {reason,stop,next,failures,phase,at,elapsed};
}
export async function reset(db){
  const {state,save}=await snapshot(db);
  return !!state.stop && await save({});
}
function fault(s,reason,elapsed=0){
  const failures=(s.failures||0)+1,stop=failures>=3;
  const at=Date.now();
  return {failures,stop,reason,at,elapsed,next:stop?0:at+(failures===1?5:15)*minute};
}
export async function schedule(db,cfg,read,send){
  if(cfg.paused)return;
  const {state:s,save}=await snapshot(db);
  const now=Date.now();
  if(s.stop||s.next>now)return;
  if(s.phase)return save(fault(s,'LAVORO_SCADUTO'));
  let rows;
  try{rows=await read()}catch(e){return save(fault(s,diagnosis(e,'LETTURA')))}
  const pending=pendingRows(rows,now,cfg.dryRun);
  await db.setJSON('clock',{at:now});
  if(!pending.length){
    if(s.failures||s.hash)await save({});
    return;
  }
  const hash=createHash('sha256').update(JSON.stringify([cfg.dryRun,pending])).digest('hex');
  if(s.hash===hash && !s.reason)
    return save({...fault(s,'RIGHE_INVARIATE'),hash});
  const token=randomUUID();
  if(!await save({token,hash,phase:'queued',dryRun:cfg.dryRun,at:now,next:now+2*minute,
    failures:s.hash && s.hash!==hash?0:s.failures||0}))return;
  try{
    if((await send(token)).status!==202)throw Error('HTTP');
  }catch{
    const current=await snapshot(db);
    if(current.state.token===token && current.state.phase==='queued')
      await current.save(fault(current.state,'AVVIO'));
  }
}
export async function execute(db,token,cfg,run){
  if(!token)return;
  const {state:s,save}=await snapshot(db);
  const at=Date.now();
  if(s.token!==token||s.phase!=='queued'||at>=s.next)return;
  if(cfg.paused||s.dryRun!==cfg.dryRun)return save({});
  if(!await save({...s,phase:'running',at,next:at+21*minute}))return;
  let reason;
  try{await run()}catch(e){reason=diagnosis(e,'ELABORAZIONE')}
  const elapsed=Date.now()-at;
  const current=await snapshot(db);
  if(current.state.token!==token||current.state.phase!=='running')return;
  const next=reason?fault(s,reason,elapsed):{hash:s.hash,at,elapsed,failures:s.failures};
  if(await current.save(next) && reason)console.warn('Ritmo',reason,next.failures,elapsed);
}
