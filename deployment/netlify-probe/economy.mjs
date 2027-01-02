import {maxLateMs} from './timing.mjs';
import {timezone} from './sheet-config.mjs';
import {retiredProbe} from '../../wa-scheduler/src/message-id.js';
import {parseSheetDate} from '../../wa-scheduler/src/util.js';
import {randomUUID,createHash} from 'node:crypto';
import {isLiveId} from '../../wa-scheduler/src/message-id.js';
import {pendingRows} from './pending-work.mjs';
const minute=60000, name='automatic-v1';
export function diagnosis(e,stage){
  if(e?.code==='SHEET_NOTE')return 'NOTA_FOGLIO';
  if(e?.code==='SHEET_RESULT')return 'ESITO_FOGLIO';
  if(e?.code==='SHEET_CLAIM')return 'PRENOTAZIONE_FOGLIO';
  const msg=String(e?.message||'');
  if(e?.code==='SESSION_BUSY'||msg==='Session already in use')return 'SESSIONE_OCCUPATA';
  if(msg==='No paired WhatsApp identity')return 'ABBINAMENTO_ASSENTE';
  if(msg==='Unexpected WhatsApp pairing request')return 'NUOVO_QR_NECESSARIO';
  if(msg==='WhatsApp connection timed out')return 'TIMEOUT_WHATSAPP';
  if(/^WhatsApp connection closed/.test(msg)){
    const code=msg.match(/\((\d{3})\)$/)?.[1];
    return code ? 'WHATSAPP_CHIUSO_'+code : 'WHATSAPP_CHIUSO';
  }
  if(msg.startsWith('Configurare RITMO_SESSION_STORE'))return 'ARCHIVIO_SESSIONE_AMBIGUO';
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
const delays=[5,15,30];
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function summary(s){
  const {reason,stop=false,next=0,failures=0,phase,at,elapsed=0}=s;
  const retries=Object.values(s.retries||{});
  const isolated=retries.filter(x=>!x.next).map(x=>x.row);
  const waiting=retries.filter(x=>x.next>Date.now()).map(({row,next,count})=>({row,next,count}));
  return {reason,stop,next,failures,phase,at,elapsed,isolated,waiting};
}
export async function reset(db){
  const {state,save}=await snapshot(db);
  if(state.phase || (!state.stop && !summary(state).isolated.length))return false;
  const retries=Object.fromEntries(Object.entries(state.retries||{}).filter(([,v])=>v.next));
  return save(Object.keys(retries).length ? {retries} : {});
}
function fault(s,reason,elapsed=0){
  const failures=(s.failures||0)+1,stop=failures>delays.length;
  const at=Date.now();
  return {retries:s.retries||{},failures,stop,reason,at,elapsed,next:stop?0:at+delays[failures-1]*minute};
}

// Keep only fingerprints, sheet positions and retry times in the control store.
export function plan(rows,cfg,s,now=Date.now()){
  const completed=new Set(s.completed||[]);
  const pending=new Set(pendingRows(rows,now,cfg.dryRun));
  const retries={}, batch=[], drafts={};
  let next=0;
  function wake(t){if(t && (!next||t<next))next=t}
  rows.forEach((v,i)=>{
    const row=i+2, id=String(v[5]??'').trim();
    const status=String(v[3]||'').trim().toUpperCase();
    if(!pending.has(v) && !['','DA INVIARE','IN INVIO','DA VERIFICARE'].includes(status))return;
    const keyFor=mode=>digest([mode,v[0],v[1],v[2],id,String(v[6]??'').trim(),v[7]||'',
      status==='DA INVIARE'?'':status]);
    const key=keyFor(cfg.dryRun), other=keyFor(!cfg.dryRun);
    // An annotation that removes a row from the queue is progress.
    if(!pending.has(v) && String(v[4]??'').startsWith('⚠ ') && ['', 'DA INVIARE'].includes(status))return;
    if(pending.has(v) && !id && !String(v[0]??'').trim() && ['', 'DA INVIARE'].includes(status)){
      // GAS can fire after each cell edit. Persist just the digest and deadline.
      const until=s.drafts?.[key] ?? now+2*minute;
      drafts[key]=until;
      if(until>now){wake(until);return}
    }
    function history(k){
      let retry=s.retries?.[k];
      if(completed.has(k)){
        const count=(retry?.count||0)+1;
        // Reconcile reservations on the ordinary clock, never in a tight loop.
        retry={count,next:status==='IN INVIO' && count>delays.length?s.at+30*minute:count>delays.length?0:s.at+delays[count-1]*minute};
      }
      if(retry)retries[k]={...retry,row};
      return retry;
    }
    const retry=history(key), foreign=history(other);
    // A row still owned by the other journal cannot be consumed in this mode.
    if(foreign || (cfg.dryRun && isLiveId(id)))return;
    if(!pending.has(v)){
      if(id!==retiredProbe && ['', 'DA INVIARE'].includes(status)){
        const when=parseSheetDate(v[0],timezone);
        if(when>now)wake(when);
      }
      return;
    }
    if(status==='IN INVIO' && retry && (!retry.next || retry.count>delays.length)){
      if(retry.next>now)wake(retry.next);
      else batch.push({key,row,identity:digest(id||row),recoverOnly:true});
      return;
    }
    if(retry && !retry.next){
      if(retry.recheckAt>now){wake(retry.recheckAt);return}
      // At the next ordinary check past the deadline allow one reconciliation,
      // never a fifth delivery. Re-read the authoritative journal in the worker.
      const when=parseSheetDate(v[0],timezone);
      if(retry.count===delays.length+1 && ['', 'DA INVIARE'].includes(status) &&
          when!==null && now-when>maxLateMs)
        batch.push({key,row,identity:digest(id||row),expiryOnly:true});
      return;
    }
    if(retry?.next>now){wake(retry.next);return}
    batch.push({key,row,identity:digest(id||row)});
  });
  return {batch,retries,next,...(Object.keys(drafts).length?{drafts}:{})};
}
export async function schedule(db,cfg,read,send){
  if(cfg.paused)return 0;
  const {state:s,save}=await snapshot(db);
  const now=Date.now();
  if(s.stop)return 0; // Existing safety stops require an explicit reset.
  if((s.phase||s.failures) && s.next>now)return s.next;
  async function fail(reason){
    const value=fault(s,reason);
    await save(value);
    return value.next;
  }
  if(s.phase)return fail('LAVORO_SCADUTO');
  let rows;
  try{rows=await read()}catch(e){return fail(diagnosis(e,'LETTURA'))}
  const {batch,retries,next,drafts}=plan(rows,cfg,s,now);
  await db.setJSON('clock',{at:now});
  if(!batch.length){
    const waiting=Object.values(retries);
    const idle=waiting.length?{retries,next,reason:s.rowReason||'RIGHE_INVARIATE',rowReason:s.rowReason}:next?{next}:{};
    if(drafts)idle.drafts=drafts;
    if((Object.keys(s).length||next) && JSON.stringify(s)!==JSON.stringify(idle)){
      if(!await save(idle))return now+minute;
      if(s.completed && waiting.length)console.info('Ritmo: verifica righe',waiting.map(x=>[x.row,x.count]));
    }
    return next;
  }
  const token=randomUUID();
  if(!await save({token,batch,retries,...(drafts?{drafts}:{}),phase:'queued',dryRun:cfg.dryRun,at:now,next:now+2*minute,
    failures:s.failures||0}))return now+minute;
  try{
    if((await send(token)).status!==202)throw Error('HTTP');
  }catch{
    const current=await snapshot(db);
    if(current.state.token===token && current.state.phase==='queued')
      await current.save(fault(current.state,'AVVIO'));
  }
  return (await snapshot(db)).state.next||now+minute;
}
export async function execute(db,token,cfg,run){
  if(!token)return;
  const {state:s,save}=await snapshot(db);
  const at=Date.now();
  if(s.token!==token||s.phase!=='queued'||at>=s.next)return;
  // Discard the queued token, not the retry history of unrelated messages.
  if(cfg.paused||s.dryRun!==cfg.dryRun)return save({retries:s.retries||{}});
  if(!await save({...s,phase:'running',at,next:at+21*minute}))return;
  const ids=new Set(s.batch?.map(x=>x.identity));
  const eligible=r=>!s.batch||ids.has(digest(r.id||r.row));
  const recovering=new Set(s.batch?.filter(x=>x.recoverOnly).map(x=>x.identity));
  eligible.recoverOnly=r=>recovering.has(digest(r.batchRow ?? (r.id||r.row)));
  const expiring=new Set(s.batch?.filter(x=>x.expiryOnly).map(x=>x.identity));
  eligible.expiryOnly=r=>expiring.has(digest(r.batchRow ?? (r.id||r.row)));
  const deferred=new Set();
  eligible.defer=r=>deferred.add(digest(r.batchRow ?? (r.id||r.row)));
  let reason;
  try{await run(eligible)}catch(e){reason=diagnosis(e,'ELABORAZIONE')}
  const elapsed=Date.now()-at;
  // A decision may have moved resumeAt past the original sheet deadline.
  for(const item of s.batch||[]){
    if(item.expiryOnly && deferred.has(item.identity) && s.retries?.[item.key])
      s.retries[item.key]={...s.retries[item.key],recheckAt:Date.now()+30*minute};
  }
  const current=await snapshot(db);
  if(current.state.token!==token||current.state.phase!=='running')return;
  const next=reason && !['PRENOTAZIONE_FOGLIO','ESITO_FOGLIO','NOTA_FOGLIO'].includes(reason)?fault(s,reason,elapsed):{
    ...(s.drafts?{drafts:s.drafts}:{}),retries:s.retries||{},completed:s.batch?.filter(x=>!deferred.has(x.identity)).map(x=>x.key)||[],at:Date.now(),elapsed,rowReason:reason,reason
  };
  if(reason)console.warn('Ritmo',reason,'righe',s.batch?.map(x=>x.row),elapsed);
  return current.save(next);
}
