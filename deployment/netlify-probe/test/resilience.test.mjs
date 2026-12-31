import test from 'node:test';
import assert from 'node:assert/strict';
import {Scheduler} from '../../../wa-scheduler/src/scheduler.js';
import {parseSheetDate,formatLocal} from '../../../wa-scheduler/src/util.js';
import {parseSheetDate as mobileDate} from '../public/app/scheduler-utils.js';
import {messages,shiftDay} from '../public/app/model.js';
import {execute,schedule,snapshot} from '../economy.mjs';
import {createBlobJournal} from '../blob-journal.mjs';
import {attachmentStore} from '../attachments.mjs';
import {withNetlifySession} from '../netlify-session.mjs';
import {maxLateMs,safetyMinutes} from '../timing.mjs';

const zone='Europe/Rome', minute=60000, key=Buffer.alloc(32,7);
const log={warn(){},info(){},error(){}};
function memory(){
  const data=new Map();
  let rev=0;
  return {data,async get(k){return structuredClone(data.get(k)?.data??null)},
    async getWithMetadata(k){return structuredClone(data.get(k)??null)},
    async set(k,v,opt={}){
      if((opt.onlyIfNew && data.has(k)) || (opt.onlyIfMatch && opt.onlyIfMatch!==data.get(k)?.etag))
        return {modified:false};
      data.set(k,{data:structuredClone(v),etag:String(++rev)});
      return {modified:true};
    },setJSON(...args){return this.set(...args)},async delete(k){data.delete(k)}};
}
function engine(rows){
  const blobs=memory(), files=attachmentStore(memory(),key), calls=[];
  const cfg={timezone:zone,maxLateMs,dryRun:false,delayMinMs:0,delayMaxMs:0,reportClaimFailures:true};
  const sheet={readMessages:async()=>({rows:structuredClone(rows)}),async setIds(){},
    get:async id=>structuredClone(rows.find(r=>r.id===id)),
    async update(id,p){const row=rows.find(r=>r.id===id);if(!row)return false;Object.assign(row,p);return true}};
  const wa={isReady:()=>true,waitReady:async()=>true,loadAttachment:files.load,
    sendText:async(jid,text,file)=>calls.push({jid,text,file}),
    sendPoll:async(jid,poll)=>calls.push({jid,poll})};
  const journal=()=>createBlobJournal({blobs,key,dryRun:false});
  const run=(eligible,state=journal())=>new Scheduler({sheet,wa,log,cfg:{...cfg,eligible},state}).tick();
  return {sheet,calls,run,wa,journal,files,blobs,cfg};
}
function row(id,date){
  return {row:2,id,date,to:'1@g.us',text:id,status:'',note:'',action:''};
}

for(const hours of [24,72])test(hours+' ore virtuali, cambio anno, interruzione combinata e ripartenza',async t=>{
  const start=Date.UTC(2026,11,31,11);
  let now=start;
  t.mock.method(Date,'now',()=>now);
  const rows=Array.from({length:hours},(_,i)=>({...row('id'+i,formatLocal(start+(i*60+5)*minute,zone).slice(0,16)),row:i+2}));
  const {run,calls,blobs,cfg,wa}=engine(rows);
  const db=memory(),jobs=[];
  const read=async()=>rows.map(r=>[r.date,r.to,r.text,r.status,r.note,r.id,r.action]);
  let offline=false,gasNext=start,checks=0;
  wa.prepare=async()=>{if(offline)throw Error('WhatsApp scollegato')};
  const tick=()=>schedule(db,cfg,read,async token=>{jobs.push(token);return {status:202}});
  for(let m=0;m<hours*60;m++){
    now=start+m*minute;
    // At 23:55 Rome GAS and the hosts go offline. No callback is delivered.
    if(m>=715 && m<736){gasNext=0;continue}
    const clock=m%safetyMinutes===0;
    if(!clock && (!gasNext || now<gasNext))continue;
    if(clock)checks++;
    if(m===750){
      await schedule(db,cfg,async()=>{throw Error('Fogli offline')},()=>assert.fail());
      assert.equal(jobs.length,0);
      continue;
    }
    offline=m===780;
    gasNext=await tick();
    while(jobs.length){
      const token=jobs.shift();
      await execute(db,token,cfg,run);
      await execute(db,token,cfg,()=>assert.fail('token riutilizzato'));
      gasNext=await tick();
    }
    if(m===780)assert.equal((await snapshot(db)).state.failures,2);
  }
  assert.equal(checks,2*hours-1);
  assert.deepEqual(calls.map(x=>x.text),rows.map(r=>r.id));
  assert.ok(rows.every(r=>r.status==='INVIATO'));
  assert.equal(blobs.data.size,hours);
  assert.equal(gasNext,0);
  assert.deepEqual((await snapshot(db)).state,{});
});

for(const type of ['file','poll'])for(const saved of [true,false]){
  test(type+' dopo arresto, successo persistito='+saved,async t=>{
    const now=Date.UTC(2027,0,31,22,59);
    let time=now;
    t.mock.method(Date,'now',()=>time);
    const r={...row(type+'-id','31/01/2027 23:59'),to:'1@g.us;2@g.us'};
    const {calls,run,files,journal}=engine([r]);
    if(type==='poll')r.poll={name:r.text,values:['A','B'],selectableCount:2};
    else await files.save(r.id,{name:'test.pdf',type:'application/pdf',base64:Buffer.from('%PDF-1.7').toString('base64')});
    const state=journal(),save=state.set;
    state.set=async(id,p)=>{
      if(!p.sent?.['1@g.us'])return save(id,p);
      if(saved)await save(id,p);
      throw Error('arresto simulato');
    };
    await assert.rejects(run(undefined,state),/arresto simulato/);
    time+=2*minute;
    await run();await run();
    assert.equal(r.status,saved?'INVIATO':'DA VERIFICARE');
    assert.deepEqual(calls.map(x=>x.jid),saved?['1@g.us','2@g.us']:['1@g.us']);
    for(const c of calls){
      if(type==='poll')assert.deepEqual(c.poll,r.poll);
      else assert.equal(c.file.buffer.toString(),'%PDF-1.7');
    }
  });
}

test('cambio mese, anno e ora italiana nel 2027, parità PWA e motore',()=>{
  assert.equal(shiftDay('2026-12-31',1),'2027-01-01');
  assert.equal(shiftDay('2027-02-28',1),'2027-03-01');
  for(const date of ['28/03/2027 02:30','31/10/2027 02:30','29/02/2027 12:00']){
    assert.equal(parseSheetDate(date,zone),null);
    assert.equal(mobileDate(date,zone),null);
    assert.equal(messages([[date,'1@g.us','test','','','id']]).upcoming[0].issue,true);
  }
  for(const [date,delta] of [['28/03/2027',1],['31/10/2027',121]]){
    const from=parseSheetDate(date+' 01:59',zone),to=parseSheetDate(date+' 03:00',zone);
    assert.equal(to-from,delta*minute);
    assert.equal(mobileDate(date+' 03:00',zone),to);
  }
});

test('la sessione preesistente sopravvive al riavvio e al rilascio del blocco',async()=>{
  const blobs=memory(),opts={blobs,key,sessionId:'ritmo',leaseMs:1200000,bufferJSON:{}};
  const sample={creds:{registered:true},keys:{demo:[1,2,3]}};
  await withNetlifySession(opts,store=>store.persist(sample));
  const before=await blobs.get('sessions/ritmo');
  await assert.rejects(withNetlifySession(opts,async store=>{
    assert.deepEqual(await store.restore(),sample);
    throw Error('arresto simulato');
  }),/arresto simulato/);
  await withNetlifySession(opts,async store=>assert.deepEqual(await store.restore(),sample));
  assert.equal(await blobs.get('sessions/ritmo'),before);
  assert.equal(blobs.data.size,1);
});

for(const event of ['edit','cancel','move','delete']){
  test('modifica tra due destinatari: '+event,async t=>{
    t.mock.method(Date,'now',()=>Date.UTC(2027,0,23,11));
    const r={...row('id','23/01/2027 12:00'),to:'1@g.us;2@g.us'};
    const rows=[r],{run,wa,journal,calls}=engine(rows);
    const send=wa.sendText;
    wa.sendText=async(...args)=>{
      await send(...args);
      if(calls.length!==1)return;
      if(event==='edit')r.text='modifica';
      if(event==='cancel')r.status='ANNULLATO';
      if(event==='delete')rows.pop();
      if(event==='move'){
        r.row=3;
        rows.unshift({...row('other',r.date),status:'INVIATO',note:'storico'});
      }
    };
    await run();await run();
    assert.deepEqual(calls.map(x=>x.jid),event==='move'?['1@g.us','2@g.us']:['1@g.us']);
    assert.ok((await journal().get('id')).sent['1@g.us']);
    if(event==='move'){
      assert.equal(rows[0].note,'storico');
      assert.equal(r.status,'INVIATO');
    }
    if(event==='edit')assert.equal(r.status,'BLOCCATO');
    if(event==='cancel'){assert.equal(r.status,'ANNULLATO');assert.match(r.note,/Già inviato a: 1@g.us/);}
    if(event==='delete')assert.equal(rows.length,0);
  });
}

import {needsWork} from '../pending-work.mjs';
import {request} from '../public/app/api.js';
import {normalizePhone} from '../../../wa-scheduler/src/util.js';
import {normalizePhone as mobilePhone} from '../public/app/scheduler-utils.js';

const instant=Date.UTC(2027,0,23,11), due='23/01/2027 12:00';
test('prefisso senza + solo per cellulare italiano completo, parità PWA',()=>{
  for(const fn of [normalizePhone,mobilePhone]){
    assert.equal(fn(393331234567),'393331234567');
    assert.equal(fn('3931234567'),'393931234567');
    assert.equal(fn('00393331234567'),'393331234567');
    assert.equal(fn('393331234567','44'),'44393331234567');
  }
});
test('prenotazione fallita e testo corretto, un solo invio dopo riavvio',async t=>{
  t.mock.method(Date,'now',()=>instant);
  const r=row('id',due),{sheet,run,calls}=engine([r]);
  const update=sheet.update;
  sheet.update=async()=>false;
  await assert.rejects(run(),{code:'SHEET_CLAIM'});
  r.text='corretto';sheet.update=update;
  await run();await run();
  assert.deepEqual(calls.map(x=>x.text),['corretto']);
  assert.equal(r.status,'INVIATO');
});
test('una prenotazione fallita non annulla lo storico parziale',async t=>{
  t.mock.method(Date,'now',()=>instant);
  const r=row('id',due),{sheet,run,calls,journal}=engine([r]);
  const update=sheet.update;
  sheet.update=async()=>false;
  await assert.rejects(run(),{code:'SHEET_CLAIM'});
  await journal().set(r.id,{sent:{'1@g.us':'ok'}});
  r.text='corretto';sheet.update=update;
  await run();assert.equal(r.status,'BLOCCATO');assert.equal(calls.length,0);
});
for(const phase of ['lookup','send','file','missing'])test('errore prima o durante il trasporto: '+phase,async t=>{
  t.mock.method(Date,'now',()=>instant);
  const r=row(['file','missing'].includes(phase)?'file-abc':'id',due);
  const {run,wa,calls}=engine([r]);
  let attempts=0;
  const fail=()=>{throw Object.assign(Error('Connection Closed'),{output:{statusCode:428}})};
  if(phase==='lookup'){
    r.to='+393331234567';
    wa.lookupNumber=async()=>++attempts===1?fail():'1@g.us';
  } else if(phase==='send')wa.sendText=async()=>{attempts++;fail()};
  else if(phase==='file')wa.loadAttachment=async()=>{
    if(++attempts===1)throw Error('Timed Out');
    return {name:'file.pdf',type:'application/pdf',buffer:Buffer.from('%PDF-')};
  };
  await run();
  assert.equal(r.status,phase==='send'?'DA VERIFICARE':phase==='missing'?'ERRORE':'DA INVIARE');
  await run();await run();
  if(phase==='send')assert.equal(attempts,1);
  assert.equal(calls.length,['file','lookup'].includes(phase)?1:0);
  if(phase==='file')assert.equal(calls[0].file.name,'file.pdf');
});
for(const [date,to,text] of [['31/02/2027 10:00','1@g.us','hi'],[due,'','hi'],[due,'1@g.us','']]){
  test('riga manuale errata, un solo avviso: '+[date,to,text],async t=>{
    t.mock.method(Date,'now',()=>instant);
    const r={...row('',date),to,text}, {run,sheet,calls}=engine([r]);
    const needs=()=>needsWork([[r.date,r.to,r.text,r.status,r.note,r.id]],instant,false);
    sheet.setIds=async([x])=>{r.id=x.id};
    assert.ok(needs());await run();
    assert.match(r.note,/^⚠ /);assert.equal(needs(),false);assert.equal(calls.length,0);
    Object.assign(r,{date:due,to:'1@g.us',text:'ok'});
    assert.ok(needs());await run();await run();assert.equal(calls.length,1);
  });
}
test('PWA distingue un rifiuto certo da una risposta persa',async t=>{
  let status=400;
  t.mock.method(globalThis,'fetch',async()=>Response.json({error:'campi'},{status}));
  await assert.rejects(request({action:'add'}),/^Error: rejected$/);
  status=503;
  await assert.rejects(request({action:'add'}),/^Error: unavailable$/);
});
test('riga futura di prova riconoscibile anche in modalità reale',()=>{
  const id='00000000-0000-4000-8000-000000000001-sim';
  assert.equal(messages([[due,'1@g.us','prova','','',id]]).upcoming[0].status,'SIMULAZIONE PROGRAMMATA');
});

test('rifiuto 463 conservato dopo il riavvio senza proseguire la lista',async t=>{
  t.mock.method(Date,'now',()=>instant);
  const r={...row('id',due),to:'1@g.us;2@g.us'};
  const {run,wa,journal}=engine([r]);
  let sends=0;
  wa.sendText=async()=>{sends++;throw Object.assign(Error('rejected'),{ackError:'463'})};
  await run();await run();
  assert.equal(sends,1);assert.equal(r.status,'DA VERIFICARE');assert.match(r.note,/463/);
  const st=await journal().get(r.id);
  assert.equal(st.inflight,'1@g.us');assert.deepEqual(st.sent,{});
});

test('riconnessione prima della ricerca a metà lista',async t=>{
  t.mock.method(Date,'now',()=>instant);
  const r={...row('id',due),to:'+393331234567;+393331234568;+393331234569'};
  const {run,wa,calls}=engine([r]);
  let ready=true,reconnects=0;
  wa.isReady=()=>ready;
  wa.waitReady=async()=>{if(!ready)reconnects++;return ready=true};
  wa.lookupNumber=async d=>{assert.ok(ready);return d+'@s.whatsapp.net'};
  const send=wa.sendText;
  wa.sendText=async(...args)=>{await send(...args);if(calls.length===1)ready=false};
  await run();await run();
  assert.equal(reconnects,1);assert.equal(calls.length,3);assert.equal(r.status,'INVIATO');
});

test('PWA conserva la chiave dopo risposta persa, la rinnova dopo la conferma',async t=>{
  const keys=[];
  t.mock.method(globalThis,'fetch',async(_,options)=>{
    keys.push(options.headers['x-ritmo-add']);
    if(keys.length===1)throw Error('offline');
    return Response.json({ok:true});
  });
  const draft={action:'add',date:due,text:'prova',to:'demo'};
  await assert.rejects(request(draft),/offline/);
  await request(draft);await request(draft);
  assert.equal(keys[0],keys[1]);assert.notEqual(keys[1],keys[2]);
});

test('lista offline, una sola attesa e ripresa dei soli mancanti',async t=>{
  t.mock.method(Date,'now',()=>instant);
  const r={...row('id',due),to:'1@g.us;2@g.us;3@g.us'};
  const {run,wa,calls}=engine([r]);
  let ready=true,offlineWait=0;
  wa.isReady=()=>ready;
  wa.waitReady=async()=>{if(!ready)offlineWait++;return ready};
  const send=wa.sendText;
  wa.sendText=async(...args)=>{await send(...args);if(calls.length===1)ready=false};
  await run();
  assert.equal(offlineWait,1);assert.equal(r.status,'DA INVIARE');
  ready=true;await run();await run();
  assert.deepEqual(calls.map(x=>x.jid),['1@g.us','2@g.us','3@g.us']);
  assert.equal(r.status,'INVIATO');
});

test('PWA conserva più chiavi incerte, cambia solo dopo verifica esplicita',async t=>{
  const {request,newAfterReview}=await import('../public/app/api.js?review');
  const keys=[];
  t.mock.method(globalThis,'fetch',async(_,opt)=>{
    keys.push(opt.headers['x-ritmo-add']);
    return Response.json({code:'DUPLICATE_REQUEST'},{status:409});
  });
  const draft={action:'add',text:'prima',settingsVersion:'a'};
  const attempt=data=>assert.rejects(request(data),/duplicate/);
  await attempt(draft);
  await attempt({...draft,text:'seconda'});
  await attempt({...draft,settingsVersion:'b'});
  assert.equal(keys[0],keys[2]);
  assert.notEqual(keys[0],keys[1]);
  const old=globalThis.confirm;
  t.after(()=>{if(old===undefined)delete globalThis.confirm;else globalThis.confirm=old});
  globalThis.confirm=()=>false;
  assert.equal(newAfterReview([]),false);
  globalThis.confirm=()=>true;
  assert.equal(newAfterReview([['','','','','','file-'+keys[0]+'-sim']]),false);
  assert.equal(newAfterReview([]),true);
  assert.equal(keys.length,3);
  await attempt(draft);
  assert.notEqual(keys[3],keys[0]);
});

test('codice di decisione errato segnalato una volta e sostituibile',async t=>{
  t.mock.method(Date,'now',()=>instant);
  const r=row('test',due),{run,wa,journal}=engine([r]);
  let attempts=0;
  wa.sendText=async()=>{attempts++;throw Error('timeout')};
  await run();
  const code=(await journal().get(r.id)).decisionCode;
  r.action='NON RICEVUTO '+(code==='1234abcd'?'8765abcd':'1234abcd');
  await run();
  assert.equal(r.status,'DA VERIFICARE');
  assert.match(r.note,/Codice non valido/);
  assert.equal(needsWork([[r.date,r.to,r.text,r.status,r.note,r.id,r.action]],instant,false),false);
  assert.equal((await journal().get(r.id)).decisionCode,code);
  r.action='RICEVUTO '+code;
  await run();
  assert.equal(r.status,'INVIATO');
  assert.equal(attempts,1);
});
test('correzione di riga futura rimuove subito il vecchio avviso',async t=>{
  t.mock.method(Date,'now',()=>instant);
  const r={...row('test',formatLocal(instant+600000,zone)),note:'⚠ manca il testo'};
  const {run,calls}=engine([r]);
  const pending=()=>needsWork([[r.date,r.to,r.text,r.status,r.note,r.id]],instant,false);
  assert.equal(pending(),true);
  await run();
  assert.equal(r.note,'');
  assert.equal(pending(),false);
  assert.equal(calls.length,0);
});

test('registro del singolo ciclo: una lettura, stessi checkpoint per 256 invii',async t=>{
  t.mock.method(Date,'now',()=>instant);
  for(const n of [1,20,256]){
    const r={...row('bulk',due),to:Array.from({length:n},(_,i)=>(i+1)+'@g.us').join(';')};
    const {blobs,run,calls,journal}=engine([r]);
    const state=createBlobJournal({blobs,key,dryRun:false,exclusiveTick:true});
    await run(undefined,state);
    assert.equal(r.status,'INVIATO');
    assert.equal(new Set(calls.map(x=>x.jid)).size,n);
    assert.equal(state.metrics.reads,1);
    assert.equal(state.metrics.writes,2*n+2);
    assert.equal(state.metrics.cached,2*n+4);
    assert.equal(state.metrics.errors,0);
    assert.ok(state.metrics.bytesWritten>0);
    const persisted=await journal().get(r.id);
    assert.equal(Object.keys(persisted.sent).length,n);
    assert.equal(persisted.inflight,null);
  }
});
test('cache privata: isolata dalle mutazioni, invalidata dopo risposta persa',async()=>{
  const blobs=memory(),store=blobs.set.bind(blobs);
  const state=createBlobJournal({blobs,key,dryRun:false,exclusiveTick:true});
  const sent={Anna:'ok'};
  await state.set('a',{sent});
  sent.Luca='non confermato';
  (await state.get('a')).sent.Mario='non confermato';
  assert.deepEqual((await state.get('a')).sent,{Anna:'ok'});
  blobs.set=async(...args)=>{await store(...args);throw Error('risposta persa')};
  await assert.rejects(state.set('a',{inflight:'Luca'}),{fatal:true});
  assert.equal((await state.get('a')).inflight,'Luca');
  assert.equal(state.metrics.reads,2);
  assert.equal(state.metrics.errors,1);
  assert.equal((await createBlobJournal({blobs,key,dryRun:false,exclusiveTick:true}).get('a')).inflight,'Luca');
});

test('controllo di scadenza isolato non apre WhatsApp, anche dopo una modifica concorrente',async t=>{
  t.mock.method(Date,'now',()=>instant);
  const old={...row('old',formatLocal(instant-86400000,zone))},current=row('current',due);
  const {run,wa,calls}=engine([old,current]);
  wa.prepare=()=>assert.fail('connessione inattesa');
  const eligible=()=>true;eligible.expiryOnly=()=>true;
  await run(eligible);
  assert.equal(old.status,'SCADUTO');assert.equal(current.status,'');assert.equal(calls.length,0);
});
test('decisione mista risveglia il cloud, avviso obsoleto riletto anche senza ID',()=>{
  assert.equal(needsWork([[due,'A','x','DA VERIFICARE','','abc',' Non ricevuto ABCDEF00 ']],instant,false),true);
  assert.equal(needsWork([[formatLocal(instant+86400000,zone),'A','x','','⚠ manca data','']],instant,false),true);
});
