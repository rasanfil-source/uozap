import {createBlobJournal} from '../blob-journal.mjs';
import {reviewPatch} from '../review-row.mjs';
import {tabs,timezone,contactsRange} from '../sheet-config.mjs';
import {refreshAlarm} from '../alarm.mjs';
import {safetyMinutes} from '../timing.mjs';
import {config as clockConfig} from './clock.mjs';
import {migrate,availableLegacy,availableLists,revision,ListError,LIMIT} from '../sheet-lists.mjs';
import {snapshot,summary,reset} from '../economy.mjs';
import { verifyMachine, engineRequest } from '../machine-auth.mjs';
import { controls, readSettings, store, sessionKey } from '../engine-state.mjs';
import { sheetValues } from '../lite-sheet.mjs';
import { sessionEnvelope } from '../session-envelope.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { attachmentStore, MAX_FORM_BYTES, validateAttachment } from '../attachments.mjs';
import { safeContactName, norm, parseSheetDate, normalizePhone, splitRecipients } from '../../../wa-scheduler/src/util.js';
import { normalizePoll } from '../../../wa-scheduler/src/poll.js';
import {hasDecision} from '../pending-work.mjs';
import { retiredProbe, messageId } from '../../../wa-scheduler/src/message-id.js';
import { saveList } from '../save-list.mjs';
async function googleSheet(){
  const {GoogleSheet}=await import('../../../wa-scheduler/src/sheet.js');
  const log={info(){},warn(){},sheetWrite(stage,status){console.warn('Ritmo: scrittura foglio',stage,status)}};
  return new GoogleSheet({sheetId:process.env.SHEET_ID,tabs,interactive:true,guardHeader:true},log,
    {credentialsJson:process.env.GOOGLE_SERVICE_ACCOUNT_JSON,sheetsOnly:true});
}
async function sheetClient(){return (await googleSheet()).api.spreadsheets;}
async function contacts(excluded){
  const source=await controls().get('lists',{type:'json'})||{};
  if(!Number.isInteger(source._sheetId))return availableLegacy(source,excluded);
  const api=await sheetClient();
  const result=await api.values.batchGetByDataFilter({spreadsheetId:process.env.SHEET_ID,requestBody:{valueRenderOption:'FORMULA',dataFilters:[{gridRange:{sheetId:source._sheetId,startColumnIndex:0,endColumnIndex:4}}]}});
  return availableLists(result.data.valueRanges?.[0]?.valueRange?.values||[],excluded);
}
const headers={'cache-control':'no-store','x-content-type-options':'nosniff'};
export function queueInfo(rows) {
  if(!rows)return null;
  const pending=rows.filter(v=>String(v[5]??'').trim()!==retiredProbe && v.slice(0,3).some(x=>String(x??'').trim()) &&
    (['','DA INVIARE','IN INVIO'].includes(String(v[3]||'').trim().toUpperCase()) ||
      (String(v[3]||'').trim().toUpperCase()==='DA VERIFICARE' && hasDecision(v[6]))));
  const now=Date.now();
  const due=pending.filter(v=>{
    const time=parseSheetDate(v[0],timezone);
    return time!==null && time<=now;
  }).length;
  const manual=pending.filter(v=>!String(v[5]??'').trim()).length;
  return {count:pending.length,due,manual,version:createHash('sha256').update(JSON.stringify([pending,due])).digest('hex')};
}
function conflict() {
  return Object.assign(new ListError('Impostazioni o coda cambiate. Aggiorna e verifica prima di riprovare.'),{code:'SETTINGS_CHANGED'});
}
async function markManualRows(simulation) {
  // Preserve the original mode even when an edit happened during a pause.
  const unmarked=rows=>rows.filter(r=>!r.id && ['', 'DA INVIARE'].includes(r.status.trim().toUpperCase())
    && (r.date || r.to.trim() || r.text.trim()));
  const sheet=await googleSheet();
  const rows=unmarked((await sheet.readMessages()).rows);
  if(!rows.length)return;
  if(rows.some(r=>!splitRecipients(r.to).length || !r.text.trim() || Number.isInteger(r.date) ||
      parseSheetDate(r.date,timezone)===null))
    throw new ListError('Completa data, ora, destinatario e testo delle righe manuali prima di cambiare modalità.');
  await sheet.setIds(rows.map(r=>({...r,id:messageId(randomUUID(),{simulation})})));
  if(unmarked((await sheet.readMessages()).rows).length)throw conflict();
}
async function changeSettings(data) {
  const db=controls(), {settings:cfg,version,condition}=await readSettings(db);
  const mode=typeof data.dryRun==='boolean', pause=typeof data.paused==='boolean';
  if(mode===pause || data.version!==version)throw conflict();
  if(pause && !data.paused && (!cfg.paused || (!cfg.dryRun &&
      (!data.queue || queueInfo(await sheetValues(process.env))?.version!==data.queue))))throw conflict();
  if(mode && cfg.dryRun!==data.dryRun)await markManualRows(cfg.dryRun);
  // A mode change is never permission to start delivery.
  const next=mode?{paused:true,dryRun:data.dryRun}:{...cfg,paused:data.paused};
  if(!(await db.setJSON('settings',{...next,revision:randomUUID()},condition)).modified)throw conflict();
}
async function pairingNotice(){
      const sealed=await store('ritmo-pairing-notices').get('current');
      let pairing=sealed?JSON.parse(sessionEnvelope(await sessionKey(),'pairing-notice').open(sealed).toString()):{status:'waiting'};
      if(pairing.qr && pairing.expiresAt<Date.now()) pairing={status:'awaiting-refresh',at:pairing.at};
      if(pairing.status==='connecting' && Date.now()-pairing.at>100000) pairing={status:'failed',at:pairing.at};
      if(pairing.status==='awaiting-refresh' && Date.now()-pairing.at>100000) pairing={status:'failed',at:pairing.at};
      return pairing;
}
export default async function(request,context) {
  const started=Date.now();
  let savedId, reconciled=false;
  const raw=request.method==='POST'?await request.text():'';
  if(Buffer.byteLength(raw)>MAX_FORM_BYTES || !verifyMachine(request,raw,process.env.RITMO_MACHINE_KEY)) return new Response(null,{status:404,headers});
  try {
    if(request.method==='GET') {
      const mobile=new URL(request.url).searchParams.get('view')==='app';
      const [config,clock,health,rows,gate,pairing,lastWake,storedLists]=await Promise.all([readSettings(controls()),controls().get('clock',{type:'json'}),controls().get('health',{type:'json'}),sheetValues(process.env).catch(()=>null),snapshot(controls()),
        mobile?undefined:pairingNotice(),controls().get('alarm-last-wake',{type:'json'}),controls().get('lists',{type:'json'})]);
      // The watchdog schedule is independent of GAS credentials.
      const interval=clockConfig.schedule==='* * * * *' ? 1 : safetyMinutes;
      const alarm={safetyMinutes:interval,lastWake:lastWake?.at,configured:Boolean(process.env.RITMO_ALARM_URL && process.env.RITMO_ALARM_KEY)};
      const lists = storedLists || {};
      // Always read the sheet. Omit only the unchanged payload, never the health data.
      const rowsVersion=mobile && rows ? createHash('sha256').update(JSON.stringify([process.env.SHEET_ID,rows])).digest('hex') : undefined;
      const rowsUnchanged=!!rowsVersion && new URL(request.url).searchParams.get('rows')===rowsVersion;
      return Response.json({settings:config.settings,settingsVersion:config.version,queue:queueInfo(rows),clock,health,alarm,rowsVersion,rowsUnchanged,rows:rowsUnchanged?undefined:rows||[],sheetError:!rows,economy:summary(gate.state),pairing,listSheet:lists._sheetId??null,lists:Number.isInteger(lists._sheetId)?[]:Object.keys(lists),sheetId:process.env.SHEET_ID},{headers});
    }
    if(request.method!=='POST') return new Response(null,{status:405,headers});
    const data=JSON.parse(raw);
    if(data.action==='directory'){
      const rows=await sheetValues(process.env,contactsRange);
      const labels=new Map();
      for(const [name,value] of rows){
        const label=String(name??'').trim(), key=norm(label), address=String(value??'').trim();
        if(!safeContactName(label) || !address)continue;
        if(!labels.has(key))labels.set(key,{label,address});
        else if(labels.get(key)?.address!==address)labels.set(key,null);
      }
      const names=[...labels.values()].filter(Boolean).map(entry=>entry.label);
      return Response.json({names},{headers});
    }
    if(data.action==='pair-status'){
      const pairing=await pairingNotice();
      const health=await controls().get('health',{type:'json'});
      return Response.json({pairing,health},{headers});
    }
    if(data.action==='review'){
      const config=await readSettings(controls());
      const id=String(data.row?.[5]??'').trim();
      if(!id || !config.version || data.version!==config.version)throw conflict();
      const sheet=await googleSheet();
      const hits=(await sheet.readMessages()).rows.filter(row=>row.id===id);
      if(hits.length!==1)throw conflict();
      const dryRun=config.settings.dryRun;
      const journal=createBlobJournal({blobs:store('ritmo-message-journal'),key:await sessionKey(),dryRun});
      const patch=reviewPatch(hits[0],await journal.get(id),data,dryRun);
      if(!patch || (await readSettings(controls())).version!==data.version ||
         !await sheet.update(id,patch,hits[0]))throw conflict();
    } else if(data.action==='migrate-list'){
      return Response.json(await migrate(controls(),await sheetClient(),process.env.SHEET_ID),{headers});
    } else if(data.action==='catalog'){
      const excluded=[];
      const lists=await contacts(excluded);
      return Response.json({excluded,catalog:Object.entries(lists).map(([name,n])=>({name,count:n.length,revision:revision(n)}))},{headers});
    } else if(data.action==='reset-auto'){
      if(!await reset(controls()))return new Response(null,{status:400,headers});
    } else if(data.action==='settings') {
      await changeSettings(data);
    } else if(data.action==='delete-list'){
      const db=controls(), record=await db.getWithMetadata('lists',{type:'json',consistency:'strong'});
      const lists=record?.data;
      if(typeof data.name!=='string' || !record?.etag || !lists || Number.isInteger(lists._sheetId) ||
        !Object.hasOwn(lists,data.name) || !Array.isArray(lists[data.name]) ||
        revision(lists[data.name])!==data.revision)throw new ListError('Lista cambiata o trasferita. Aggiorna il pannello.');
      const next={...lists};
      delete next[data.name];
      if(!(await db.setJSON('lists',next,{onlyIfMatch:record.etag})).modified)
        throw new ListError('Liste cambiate nel frattempo. Aggiorna il pannello.');
    } else if (data.action === 'save-list') {
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      const entries = typeof data.recipients === 'string' ? splitRecipients(data.recipients) : [];
      const numbers = entries.map(entry => /^\+[1-9][\d ().-]*$/.test(entry) && normalizePhone(entry, '39'));
      if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u.test(name) || !numbers.length
        || new Set(numbers).size > LIMIT || numbers.some(number => !number)) {
        return new Response(null,{status:400,headers});
      }
      if (!await saveList(controls(), name, [...new Set(numbers)].map(number => '+' + number))) {
        throw new ListError('Controlla se la lista esiste con maiuscole diverse, se hai raggiunto 30 liste o se la gestione è passata alla scheda Liste.');
      }
    } else if(data.action==='add') {
      const lists = data.list ? await contacts() : {};
      if(data.list && (!Object.hasOwn(lists,data.list)||data.revision!==revision(lists[data.list])))
        throw Object.assign(new ListError('Lista cambiata. Riapri la composizione e controlla i destinatari.'),{code:'LIST_CHANGED'});
      const to = data.list && Object.hasOwn(lists, data.list) ? lists[data.list].join('; ')
        : !data.list && typeof data.to === 'string' ? data.to.trim() : '';
      if(typeof data.date!=='string'||!(parseSheetDate(data.date,timezone)>Date.now()) || !splitRecipients(to).length || to.length>12000
        || typeof data.text!=='string' || (!data.text.trim() && !data.attachment) || data.text.length>4000) return new Response(null,{status:400,headers});
      let file;
      if (data.attachment) {
        try { file = validateAttachment(data.attachment); }
        catch { return new Response(null,{status:400,headers}); }
      }
      let poll;
      if (data.poll) {
        if (data.attachment) return new Response(null,{status:400,headers});
        try { poll = normalizePoll({name:data.text,values:data.poll.values}); }
        catch { return new Response(null,{status:400,headers}); }
      }
      const sheet=await googleSheet();
      const current = await readSettings(controls());
      if(data.settingsVersion !== undefined && data.settingsVersion !== current.version)
        throw Object.assign(new ListError('Impostazioni cambiate. Aggiorna il pannello e riapri la composizione.'),{code:'SETTINGS_CHANGED'});
      const simulation = data.simulation === true || current.settings.dryRun;
      // A retry after a lost response must not append a second live message.
      const requestId=data.requestId ?? randomUUID();
      if(typeof requestId!=='string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId))
        return new Response(null,{status:400,headers});
      const id = messageId(requestId, {file,poll,simulation});
      let releaseRejected;
      if(data.requestId){
        const key='drafts/'+requestId;
        const signature=createHash('sha256').update(JSON.stringify([id,data.date,to,data.text,poll,data.attachment])).digest('hex');
        const db=controls();
        const draft={at:Date.now(),signature,attempt:randomUUID(),phase:'append'};
        releaseRejected=async()=>{
          const current=await db.getWithMetadata(key,{type:'json',consistency:'strong'});
          if(!current?.etag || current.data?.attempt!==draft.attempt || current.data.phase!=='append')return false;
          const released=await db.setJSON(key,{...draft,phase:'rejected'},{onlyIfMatch:current.etag});
          return released.modified;
        };
        const initial=file?{...draft,phase:'upload'}:draft;
        let claim=await db.setJSON(key,initial,{onlyIfNew:true});
        if(claim.modified)console.info('Ritmo archivio',{draftsAdded:1,initialBytes:Buffer.byteLength(JSON.stringify(initial))});
        if(file || !claim.modified){
          // Only pre-append or definitively rejected writes may be reclaimed.
          // An old claim, a lost append response or a CAS conflict must never authorize a second append.
          const record=await db.getWithMetadata(key,{type:'json',consistency:'strong'});
          claim={modified:false};
          if(record?.etag && (record.data?.phase==='rejected' || (file && record.data?.phase==='upload')) && record.data.signature===signature){
            if(file){
              const files=attachmentStore(store('ritmo-attachments'),await sessionKey());
              await files.ensure(id,file);
            }
            claim=await db.setJSON(key,{...draft,phase:'append'},{onlyIfMatch:record.etag});
          }
        }
        if(!claim.modified){
          const prior=await controls().get(key,{type:'json',consistency:'strong'});
          if(prior?.signature===signature){
            // A lost response is not evidence that the first append failed.
            // If Sheets is unavailable, keep the original claim and return 409.
            let rows=[];
            try { ({rows}=await sheet.readMessages()); }
            catch { console.warn('Ritmo: verifica del salvataggio non disponibile'); }
            const found=rows.filter(row=>row.id===id);
            if(found.length===1 && parseSheetDate(found[0].date,timezone)===parseSheetDate(data.date,timezone) && found[0].to===to &&
               found[0].text===(poll?.name??data.text) && !found[0].pollError &&
               JSON.stringify(found[0].poll)===JSON.stringify(poll??null)){
              reconciled=true;
            }
          }
        }
        if(!claim.modified && !reconciled)throw Object.assign(new ListError('Salvataggio già tentato. Controlla il foglio e verifica la presenza della riga prima di creare una nuova programmazione.'),{code:'DUPLICATE_REQUEST'});
      }
      if (!data.requestId && file) await attachmentStore(store('ritmo-attachments'), await sessionKey()).save(id, file);
      if (!reconciled) {
        const sheetDate=data.date.replace(/^(\d{4})-(\d{2})-(\d{2})[T ]/,'$3/$2/$1 ');
        try { await sheet.appendMessage({date:sheetDate,to,text:poll?.name ?? data.text,id,poll}); }
        catch(error){
          if(error.notAppended){
            if(releaseRejected && !await releaseRejected())throw error;
            if(error.code==='HEADER_CONFLICT')throw new ListError('La prima riga di Messaggi sembra contenere dati. Verifica le intestazioni prima di riprovare.');
            if(error.code==='POLL_COLUMN_OCCUPIED')
              return Response.json({code:error.code,error:'Sondaggio non salvato. Controlla la colonna H e sposta gli appunti prima di riprovare.'},{status:409,headers});
            return Response.json({code:'NOT_APPENDED'},{status:409,headers});
          }
          throw error;
        }
      }
      savedId=id;
    } else if(data.action==='pair'||data.action==='restore') {
      const r=await engineRequest(context.site.url.replace(/\/$/,''),process.env.RITMO_MACHINE_KEY,'/.netlify/functions/dispatch-background',{action:data.action});
      if(r.status!==202) throw new Error('Worker non disponibile');
    } else return new Response(null,{status:400,headers});
    let alarmOk=true;
    if(['review','add','settings','reset-auto'].includes(data.action)){
      // Reserve time for the response even after a slow append. Keep the refresh alive where supported.
      const budget=Math.max(1,16500-(Date.now()-started));
      const remaining=Math.min(5000,budget);
      const task=refreshAlarm(budget);
      context?.waitUntil?.(task);
      let timer;
      try{alarmOk=await Promise.race([task,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),remaining)})]);}
      finally{clearTimeout(timer);}
    }
    return Response.json({ok:true,alarmOk,id:savedId,...(reconciled ? {reconciled:true} : {})},{headers});
  } catch (e) {
    if(e instanceof ListError)return Response.json({error:e.message,code:e.code},{status:409,headers});
    const status=e?.httpStatus ?? e?.response?.status ?? e?.cause?.httpStatus;
    console.warn('Ritmo controllo non completato',{method:request.method,elapsedMs:Date.now()-started,
      status:Number.isInteger(status)?status:0,stage:e?.notAppended?'preparazione':savedId?'sveglia':'operazione'});
    return Response.json({error:'Operazione non completata. Controlla lo stato prima di riprovare.'},{status:503,headers}); }
}
