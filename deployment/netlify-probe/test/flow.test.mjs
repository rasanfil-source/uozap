import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks,createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createHmac,generateKeyPairSync} from 'node:crypto';
import vm from 'node:vm';
import {request} from '../public/app/api.js';
import {serviceStatus} from '../public/app/model.js';

// In-memory conditional writes, per-key revisions and separate session/journal stores.
function memory(){
  const entries=new Map();
  let rev=0;
  return {
    async get(k){return structuredClone(entries.get(k)?.data??null)},
    async getWithMetadata(k){return structuredClone(entries.get(k)??null)},
    async delete(k){entries.delete(k)},
    async set(k,data,opt={}){
      if((opt.onlyIfNew && entries.has(k))||(opt.onlyIfMatch && entries.get(k)?.etag!==opt.onlyIfMatch))
        return {modified:false};
      entries.set(k,{data:structuredClone(data),etag:String(++rev)});
      return {modified:true};
    },
    setJSON(...args){return this.set(...args)}
  };
}

// Intercept the installed Google SDK at the transport, after request construction.
function spreadsheet(t,rows,fail,writes){
  const {auth}=createRequire(new URL('../../../wa-scheduler/src/sheet.js',import.meta.url))('@googleapis/sheets');
  let seq=0;
  const refs=new Map();
  t.mock.method(auth.JWT.prototype,'request',async opts=>{
    const route=decodeURIComponent(String(opts.url)).split('/spreadsheets/mock')[1];
    const body=opts.data && JSON.parse(JSON.stringify(opts.data));
    const reply=data=>({data:structuredClone(data)});
    const lookup=filter=>refs.get(filter.developerMetadataLookup.metadataId);
    switch(route){
      case '/values/Messaggi!H1:H':return reply({values:[['Note'],['appunto privato']]});
      case '/values/Messaggi!A1:H1':return reply({values:[['Data e ora','Destinatario']]});
      case '/values/Messaggi!A2:G:append':
        if(fail.refuse)throw Object.assign(Error('refused'),{response:{status:403}});
        if(fail.unknown)throw Error('offline');
        rows.push(body.values[0]);
        if(fail.lost)throw Error('lost');
        return reply({});
      case '/values:batchGet':{
        const [ids,target]=opts.params.ranges;
        assert.equal(ids,'Messaggi!F2:F');
        const index=Number(/^Messaggi!A(\d+):H\1$/.exec(target)[1])-2;
        return reply({valueRanges:[{values:rows.map(r=>[r[5]])},{values:rows[index]?[rows[index]]:[]},{}]});
      }
      case '/values/Messaggi!A1:H':return reply({values:[[],...rows]});
      case '/values/Messaggi!F2:F':return reply({values:rows.map(r=>[r[5]])});
      case '/values/Rubrica!A2:B':return reply({});
      case '':return reply({sheets:[{properties:{title:'Messaggi',sheetId:0}}]});
      case ':batchUpdate':{
        const {createDeveloperMetadata:add,deleteDeveloperMetadata:del}=body.requests[0];
        if(del){refs.delete(del.dataFilter.developerMetadataLookup.metadataId);return reply({})}
        const range=add.developerMetadata.location.dimensionRange;
        assert.equal(range.endIndex,range.startIndex+1);
        refs.set(++seq,rows[range.startIndex-1]);
        return reply({replies:[{createDeveloperMetadata:{developerMetadata:{metadataId:seq}}}]});
      }
      case '/values:batchGetByDataFilter':
        return reply({valueRanges:[{valueRange:{values:[lookup(body.dataFilters[0])]}}]});
      case '/values:batchUpdateByDataFilter':{
        // Reproduce the rejected Google request from the previous engine.
        if(fail.legacy)delete body.data[0].majorDimension;
        const {dataFilter,majorDimension,values:[cells]}=body.data[0], row=lookup(dataFilter);
        if(majorDimension!=='ROWS')throw Object.assign(Error('Invalid dataFilterValueRange[0]'),{code:400});
        if(fail.status===cells[3])throw Object.assign(Error('offline'),{code:403});
        cells.forEach((v,i)=>{if(v!==null)row[i]=v});
        writes.push(row[3]);
        return reply({totalUpdatedRows:1});
      }
      default:throw Error('Richiesta inattesa '+route);
    }
  });
  return refs;
}

// Only bridge the synchronous GAS HTTP call to the asynchronous local wake handler.
function gas(wake,mail){
  const props=new Map(Object.entries(process.env).filter(([k])=>['RITMO_ALARM_KEY','RITMO_ENGINE_URL'].includes(k)));
  const alarms=new Set();
  let seq=0;
  const api={Date,console,
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    Session:{getEffectiveUser:()=>({getEmail:()=>process.env.RITMO_OWNER_EMAIL})},
    MailApp:{sendEmail:(...v)=>mail.push(v)},
    Utilities:{computeHmacSha256Signature:(msg,k)=>[...createHmac('sha256',k).update(msg).digest()]},
    ContentService:{createTextOutput:s=>s},
    UrlFetchApp:{fetch:async(url,opt)=>{
      const result=await wake(new Request(url,opt));
      assert.equal(result.status,200);
      const text=await result.text();
      return {getContentText:()=>text};
    }},
    ScriptApp:{getProjectTriggers:()=>[...alarms],deleteTrigger:t=>alarms.delete(t),
      newTrigger:name=>({timeBased:()=>({at:d=>({create:()=>{
        const uid=String(++seq);
        const trigger={getUniqueId:()=>uid,getHandlerFunction:()=>name,time:+d};
        alarms.add(trigger);
        return trigger;
      }})})})}
  };
  const script=readFileSync(new URL('../alarm-script/Code.gs',import.meta.url),'utf8')
    .replace(/function (doPost|svegliaRitmo|sincronizza_|modificaRitmo|installaRitmo)\(/g,'async function $1(')
    .replaceAll('sincronizza_();','await sincronizza_();')
    .replace('sincronizza_(e && e.triggerUid);','await sincronizza_(e && e.triggerUid);')
    .replace('=UrlFetchApp.fetch','=await UrlFetchApp.fetch');
  vm.runInNewContext(script,api);
  return {...api,next(){assert.ok(alarms.size<=1);return [...alarms][0]?.time??0}};
}

test('PWA → pannello → sveglia GAS → coda → Fogli → WhatsApp simulato → agenda',async t=>{
  const origin='https://test.invalid',site={url:'https://mock-engine.netlify.app'},email='test@example.invalid';
  const env={RITMO_MACHINE_KEY:'a'.repeat(64),RITMO_SESSION_KEY:'b'.repeat(64),RITMO_SESSION_STORE:'fake-session',
    RITMO_OWNER_EMAIL:email,RITMO_PANEL_ORIGIN:origin,RITMO_ENGINE_URL:site.url,SHEET_ID:'mock',
    RITMO_ALARM_KEY:'c'.repeat(64),RITMO_ALARM_URL:'https://script.google.com/macros/s/test/exec',
    GOOGLE_SERVICE_ACCOUNT_JSON:JSON.stringify({client_email:email,private_key:generateKeyPairSync('rsa',{
      modulusLength:2048,privateKeyEncoding:{format:'pem',type:'pkcs8'}}).privateKey})};
  const saved=process.env;
  process.env={...saved,...env};
  const db=new Map(),rows=[],writes=[],sent=[],mail=[],jobs=[],fail={};
  let now=Date.UTC(2026,11,30,6,44),lastPost;
  t.mock.method(Date,'now',()=>now);
  const refs=spreadsheet(t,rows,fail,writes);
  const store=name=>{if(!db.has(name))db.set(name,memory());return db.get(name)};
  globalThis.testFlow={store,wa:async()=>({
    isReady:()=>true,waitReady:async()=>true,close:async()=>{},prepare:async()=>{},
    selfJid:async()=>'self@test.invalid',findGroups:async()=>[],
    sendText:async(jid,text)=>{sent.push([jid,text]);if(fail.uncertain)throw Error('timeout')}
  })};
  const mocks={
    '@netlify/blobs':'export const getStore=({name})=>globalThis.testFlow.store(name);export const listStores=()=>({stores:[]})',
    '../cloud-whatsapp.mjs':'export const cloudWhatsApp=globalThis.testFlow.wa',
    '@whiskeysockets/baileys':'export const BufferJSON={}',pino:'export default ()=>({})'
  };
  const hooks=registerHooks({resolve(s,c,next){
    return Object.hasOwn(mocks,s)?{shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(mocks[s])}:next(s,c)
  }});
  t.after(()=>{hooks.deregister();delete globalThis.testFlow;process.env=saved});
  const api=(await import('../panel-functions/ritmo-api.mjs')).default;
  const routes={};
  for(const name of ['control','bootstrap','wake','dispatch-background','clock'])
    routes[name]=(await import('../engine-functions/'+name+'.mjs')).default;
  const alarm=gas(req=>routes.wake(req,{site}),mail);
  const panel=req=>api(req,{user:{email}});
  t.mock.method(globalThis,'fetch',async(url,opt)=>{
    if(url==='/.netlify/functions/ritmo-api'){
      const req=new Request(origin+url,opt);
      req.headers.set('origin',origin);
      if(req.method==='POST')lastPost=req.clone();
      return panel(req);
    }
    if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'test',expires_in:3600});
    if(String(url).startsWith('https://sheets.googleapis.com/v4/spreadsheets/mock/values/'))
      return Response.json({values:[[],...rows]});
    if(url===env.RITMO_ALARM_URL && fail.timeout){
      fail.latePost=opt.body;
      opt.signal.throwIfAborted();
      throw Error('deadline missing');
    }
    if(url===env.RITMO_ALARM_URL && fail.slow)return new Promise(resolve=>{fail.release=()=>resolve(new Response('ok'))});
    if(url===env.RITMO_ALARM_URL && fail.alarm)return new Response('denied');
    if(url===env.RITMO_ALARM_URL)return new Response(await alarm.doPost({postData:{contents:opt.body}}));
    assert.equal(new URL(url).origin,site.url);
    const name=new URL(url).pathname.split('/').pop(),req=new Request(url,opt);
    if(name==='dispatch-background'){jobs.push(req);return new Response(null,{status:202})}
    return routes[name](req,{site});
  });
  const readPanel=async()=> (await panel(new Request(origin))).json();
  const configure=(state,change)=>panel(new Request(origin,{method:'POST',headers:{origin},
    body:JSON.stringify({action:'settings',version:state.settingsVersion,queue:state.queue?.version,...change})}));
  const settings=async(paused,dryRun=false)=>{
    let state=await readPanel();
    if(state.settings.dryRun!==dryRun){
      assert.deepEqual(await (await configure(state,{dryRun})).json(),{ok:true,alarmOk:true});
      const previous=state;
      state=await readPanel();
      assert.equal(state.settings.paused,true);
      assert.equal((await configure(previous,{paused:false})).status,409);
    }
    if(state.settings.paused!==paused)
      assert.deepEqual(await (await configure(state,{paused})).json(),{ok:true,alarmOk:true});
  };
  const send=(time,text)=>request({action:'add',date:'2026-12-30 '+time,to:'Me stesso',text});
  const run=async()=>{
    assert.equal(jobs.length,1);
    const job=jobs.shift();
    await routes['dispatch-background'](job.clone());
    await routes['dispatch-background'](job);
    assert.equal(refs.size,0);
    assert.equal(await store('fake-session').get('locks/ritmo'),null);
  };
  const wake=async()=>{
    assert.ok(alarm.next()>=now);
    now=alarm.next();
    await alarm.svegliaRitmo();
    await run();
  };
  for(const partial of [{paused:false},{dryRun:false},{paused:null,dryRun:false}]){
    await store('ritmo-control').setJSON('settings',partial);
    assert.deepEqual((await request()).settings,{paused:true,dryRun:true});
  }
  const old=await readPanel();
  assert.equal((await configure(old,{paused:false,dryRun:false})).status,409);
  assert.equal((await configure(old,{dryRun:false})).status,200);
  const frozen=await readPanel();
  const stale=await panel(new Request(origin,{method:'POST',headers:{origin},body:JSON.stringify({
    action:'add',settingsVersion:old.settingsVersion,date:'2026-12-30 07:46',to:'Me stesso',text:'bozza'
  })}));
  assert.equal(stale.status,409);
  assert.equal(rows.length,0);
  rows.push(['2026-12-30 07:46','Me stesso','nuovo']);
  assert.equal((await configure(frozen,{paused:false})).status,409);
  rows.pop();
  await settings(false);
  await assert.rejects(request({action:'add',list:'rimossa',revision:'x'}),/revision/);
  const view=await request();
  assert.ok(view.settingsVersion);
  assert.match(view.rowsVersion,/^[a-f0-9]{64}$/);
  assert.equal((await request(undefined,view)).rows,view.rows);
  rows.push(['01/01/2027 15:05','Mario','modifica esterna']);
  const freshRows=await request(undefined,view);
  assert.notEqual(freshRows.rowsVersion,view.rowsVersion);
  assert.equal(freshRows.rows[0][2],'modifica esterna');
  rows.pop();
  await assert.rejects(request({action:'add',date:'2026-12-30 07:46',text:'vecchio',to:'Me stesso',settingsVersion:'old'}),/conflict/);
  const survey={action:'add',date:'2026-12-30 07:46',to:'Me stesso',text:'Quando?',poll:{values:['A','B']}};
  for(let i=0;i<2;i++){
    const response=await panel(new Request(origin,{method:'POST',headers:{origin,'content-type':'application/json'},
      body:JSON.stringify({...survey,requestId:'00000000-0000-4000-8000-000000000022'})}));
    assert.equal(response.status,409);
    const failure=await response.json();
    assert.equal(failure.code,'POLL_COLUMN_OCCUPIED');
    assert.match(failure.error,/colonna H/);
    assert.doesNotMatch(failure.error,/appunto privato/);
  }
  assert.equal(rows.length,0);
  const archive=[];
  const log=t.mock.method(console,'info',(tag,metrics)=>{if(tag==='Ritmo archivio')archive.push(metrics)});
  fail.unknown=true;
  await assert.rejects(send('07:46','incerto'),/unavailable/);
  fail.unknown=false;
  await assert.rejects(send('07:46','incerto'),/duplicate/);
  fail.refuse=true;
  await assert.rejects(send('07:46','prova'),/notSaved/);
  const retryKey=lastPost.headers.get('x-ritmo-add');
  fail.refuse=false;
  assert.equal(rows.length,0);
  fail.lost=true;
  await assert.rejects(send('07:46','prova'),/unavailable/);
  fail.lost=false;
  assert.equal(rows.length,1);
  assert.equal(rows[0][0],'30/12/2026 07:46');
  assert.deepEqual(await send('07:46','prova'),{alarmOk:true});
  assert.equal(lastPost.headers.get('x-ritmo-add'),retryKey);
  const confirmed=await panel(lastPost.clone());
  assert.equal(confirmed.status,200);
  assert.equal((await confirmed.json()).reconciled,true);
  log.mock.restore();
  assert.equal(archive.length,2);
  assert.ok(archive.every(entry=>entry.draftsAdded===1 && entry.initialBytes>0 && Object.keys(entry).length===2));
  assert.equal(rows.length,1);
  const changed=await lastPost.clone().json();
  changed.text='testo differente';
  const conflict=await panel(new Request(lastPost,{body:JSON.stringify(changed)}));
  assert.equal(conflict.status,409);
  assert.equal((await conflict.json()).code,'DUPLICATE_REQUEST');
  assert.equal(rows.length,1);
  assert.equal(alarm.next(),now+120000);
  assert.equal(jobs.length,0);
  await settings(true);
  assert.equal(alarm.next(),0);
  await settings(false);
  fail.legacy=true;
  await wake();
  assert.equal(sent.length,0);
  const pending=await request();
  assert.equal(pending.economy.reason,'PRENOTAZIONE_FOGLIO');
  assert.match(serviceStatus(pending,[]).notice,/Prenotazione/);
  assert.equal(alarm.next(),now+300000);
  delete fail.legacy;
  await wake();
  assert.deepEqual(sent,[['self@test.invalid','prova']]);
  assert.deepEqual(writes,['IN INVIO','INVIATO']);
  assert.equal((await request()).rows[0][3],'INVIATO');
  assert.equal(alarm.next(),0);
  await send('07:55','esito perso');
  fail.status='INVIATO';
  await wake();
  assert.equal(rows[1][3],'IN INVIO');
  assert.equal(sent.length,2);
  await run(); // the persisted state changed to IN INVIO, reconcile once immediately
  const recovery=await request();
  assert.equal(recovery.economy.reason,'ESITO_FOGLIO');
  assert.equal(recovery.economy.stop,false);
  assert.equal(sent.length,2);
  assert.equal(alarm.next(),now+300000);
  delete fail.status;
  await wake();
  assert.equal(rows[1][3],'INVIATO');
  assert.equal(sent.length,2);
  await send('08:01','incerto');
  fail.uncertain=true;
  await wake();
  assert.equal(rows[2][3],'DA VERIFICARE');
  assert.ok(mail.some(([to,,body])=>to===email && /DA VERIFICARE/.test(body)));
  await alarm.svegliaRitmo();
  assert.equal(jobs.length,0);
  assert.equal(sent.length,3);
  delete fail.uncertain;
  await send('08:05','da annullare');
  rows[3][3]='ANNULLATO';
  await alarm.modificaRitmo({range:{getSheet:()=>({getName:()=>'Messaggi'})}});
  assert.equal(alarm.next(),0);
  fail.alarm=true;
  assert.deepEqual(await send('08:10','troppo tardi'),{alarmOk:false});
  assert.equal(alarm.next(),0);
  now+=4*3600000;
  await routes.clock(null,{site});
  delete fail.alarm;
  await run();
  assert.equal(rows[4][3],'SCADUTO');
  assert.equal(sent.length,3);
  assert.equal(alarm.next(),0);

  await settings(false,true);
  await send('12:10','simulazione');
  await wake();
  assert.equal(rows[5][3],'SIMULATO');
  await send('12:12','simulazione mantenuta');
  await settings(false);
  await wake();
  assert.equal(rows[6][3],'SIMULATO');
  assert.equal(sent.length,3);

  // A persistent claim error must isolate only this row, including after a safety check.
  await send('12:15','inaccessibile');
  fail.status='IN INVIO';
  await wake();
  for(const minutes of [5,15,30]){
    assert.equal(alarm.next(),now+minutes*60000);
    await wake();
  }
  const isolated=await request();
  assert.deepEqual(isolated.economy.isolated,[9]);
  assert.match(serviceStatus(isolated,[]).notice,/Tentativi esauriti.*9/);
  assert.equal(isolated.economy.stop,false);
  await routes.clock(null,{site});
  assert.equal(jobs.length,0);
  delete fail.status;
  await send('13:10','indipendente');
  await wake();
  assert.equal(rows[7][3],'');
  assert.equal(rows[8][3],'INVIATO');
  assert.deepEqual(sent.at(-1),['self@test.invalid','indipendente']);
  assert.equal(sent.length,4);
  assert.equal(alarm.next(),0);

  // The operator has isolated two unrelated overdue rows before a controlled test.
  // A retry limit belongs to the original mode. Explicitly suspend the failed row as well.
  rows[7][3]='SOSPESO';
  await settings(true);
  rows.push(['2026-12-30 12:36','Me stesso','precedente','SOSPESO','','old-self'],
    ['2026-12-30 12:40','Contatto demo','precedente','SOSPESO','','old-contact']);
  const before=structuredClone(rows);
  await settings(true,true);
  await send('13:15','prova isolata');
  assert.equal(alarm.next(),0);
  await settings(false,true);
  await wake();
  assert.equal(rows.at(-1)[3],'SIMULATO');
  assert.equal(sent.length,4);
  await settings(true,true);
  await settings(true,false);
  await send('13:18','prova personale');
  assert.equal(alarm.next(),0);
  await settings(false,false);
  await wake();
  await routes.clock(null,{site});
  assert.equal(rows.at(-1)[3],'INVIATO');
  assert.deepEqual(sent.slice(4),[['self@test.invalid','prova personale']]);
  assert.equal(jobs.length,0);
  await settings(true,false);
  assert.deepEqual(rows.slice(0,before.length),before);
  assert.deepEqual((await request()).settings,{paused:true,dryRun:false});
  assert.equal(alarm.next(),0);

  const edit=()=>alarm.modificaRitmo({range:{getSheet:()=>({getName:()=>'Messaggi'})}});
  // Only A-C are typed. A paused test has never been observed by the worker.
  await settings(true,true);
  rows.push(['2026-12-30 13:20','Me stesso','prova da foglio']);
  await edit();
  assert.equal(alarm.next(),0);
  await settings(true,false);
  assert.match(rows.at(-1)[5],/-sim$/);
  await settings(false);
  await wake();
  assert.equal(rows.at(-1)[3],'SIMULATO');
  assert.equal(sent.length,5);

  rows.push(['2026-12-30 13:25','Me stesso','diretto dal foglio']);
  await edit();
  assert.equal(jobs.length,0);
  assert.equal(alarm.next(),now+5*60000);
  rows.at(-1)[0]='2026-12-30 13:27';
  await edit();
  assert.equal(alarm.next(),now+7*60000);
  await wake();
  assert.equal(rows.at(-1)[3],'INVIATO');
  assert.ok(rows.at(-1)[5]);
  assert.deepEqual(sent.slice(5),[['self@test.invalid','diretto dal foglio']]);
  await settings(true);
  rows.push(['2026-12-30 13:29','Me stesso','reale in pausa']);
  await edit();
  await settings(false,true);
  assert.ok(rows.at(-1)[5]);
  assert.doesNotMatch(rows.at(-1)[5],/-sim$/);
  assert.equal(alarm.next(),0);
  now+=120000;
  await edit();
  assert.equal(jobs.length,0);
  assert.ok(!rows.at(-1)[3]);
  await settings(false);
  await run();
  assert.deepEqual(sent.slice(6),[['self@test.invalid','reale in pausa']]);
  await edit();
  fail.slow=true;
  const length=rows.length;
  assert.deepEqual(await send('13:50','sveglia lenta'),{alarmOk:false});
  assert.equal(rows.length,length+1);
  assert.ok((await lastPost.clone().json()).text);
  const repeated=await panel(lastPost);
  assert.equal(repeated.status,200);
  const receipt=await repeated.json();
  assert.equal(receipt.reconciled,true);
  assert.equal(receipt.alarmOk,false);
  assert.equal(rows.length,length+1);
  fail.release();
  assert.equal(jobs.length,0);
  assert.equal(alarm.next(),0);

  // GAS can complete its POST after the watchdog has already taken over.
  delete fail.slow;
  now=Date.UTC(2026,11,30,12,51);
  const timeout=AbortSignal.timeout.bind(AbortSignal);
  const deadlines=[];
  t.mock.method(AbortSignal,'timeout',ms=>{
    deadlines.push(ms);
    return ms===6000 ? AbortSignal.abort(Error('timeout GAS')) : timeout(ms);
  });
  fail.timeout=true;
  await routes.clock(null,{site});
  assert.deepEqual(deadlines.slice(0,2),[26000,6000]);
  assert.equal(jobs.length,1);
  delete fail.timeout;
  assert.equal(await alarm.doPost({postData:{contents:fail.latePost}}),'ok');
  assert.equal(jobs.length,1);
  const beforeFallback=sent.length;
  await run();
  assert.deepEqual(sent.slice(beforeFallback),[['self@test.invalid','sveglia lenta']]);
  assert.equal(rows.at(-1)[3],'INVIATO');
  assert.equal(jobs.length,0);

  // An incomplete draft cannot silently change mode or receive a permanent ID.
  const modeSnapshot=await readPanel();
  rows.push(['','Mario','']);
  const modeRejection=await configure(modeSnapshot,{dryRun:!modeSnapshot.settings.dryRun});
  assert.equal(modeRejection.status,409);
  assert.equal(rows.at(-1)[5],undefined);
  rows.pop();
  // Upload interruption before append, lost upload receipt and concurrent retries.
  const files=store('ritmo-attachments'), write=files.set.bind(files);
  const draft={action:'add',requestId:'00000000-0000-4000-8000-000000000008',
    date:'2026-12-30 15:10',to:'Me stesso',text:'file',
    attachment:{name:'example.pdf',type:'application/pdf',base64:'YWJj'}};
  const upload=(value=draft)=>panel(new Request(origin,{method:'POST',headers:{origin},body:JSON.stringify(value)}));
  const beforeUpload=rows.length;
  files.set=async()=>{throw Error('offline')};
  assert.equal((await upload()).status,503);
  assert.equal(rows.length,beforeUpload);
  assert.equal((await upload({...draft,text:'changed'})).status,409);
  files.set=async(...args)=>{await write(...args);throw Error('lost receipt')};
  const concurrent=await Promise.all([upload(),upload()]);
  assert.ok(concurrent.some(r=>r.status===200));
  assert.ok(concurrent.every(r=>[200,409].includes(r.status)));
  assert.equal(rows.length,beforeUpload+1);
  assert.equal(rows.at(-1)[6],'ALLEGATO:file-'+draft.requestId);
  assert.equal((await (await upload()).json()).reconciled,true);
  assert.equal(rows.length,beforeUpload+1);
  rows.pop(); // disappearance after possible append is never permission to append again
  assert.equal((await upload()).status,409);
  assert.equal(rows.length,beforeUpload);
  files.set=write;
  const large={...draft,text:'',attachment:{...draft.attachment,base64:Buffer.alloc(4000000,42).toString('base64')}};
  delete large.requestId;
  const mobileUpload=()=>panel(new Request(origin,{method:'POST',
    headers:{origin,'x-ritmo-view':'app','x-ritmo-add':'d'.repeat(32)},body:JSON.stringify(large)}));
  assert.equal((await mobileUpload()).status,200);
  assert.equal(rows.length,beforeUpload+1);
  const stored=await files.get(rows.at(-1)[5]);
  assert.ok(stored instanceof ArrayBuffer && stored.byteLength<4000256);
  assert.equal((await (await mobileUpload()).json()).reconciled,true);
  assert.equal(rows.length,beforeUpload+1);
});


test('lotto di 20 messaggi, limiti distinti anche senza pause del trasporto',async t=>{
  const {GoogleSheet}=await import('../../../wa-scheduler/src/sheet.js');
  const {Scheduler}=await import('../../../wa-scheduler/src/scheduler.js');
  const rows=Array.from({length:20},(_,i)=>['30/12/2026 10:00','Me stesso','test '+i,'','','id'+i,'']);
  const refs=spreadsheet(t,rows,{},[]);
  const log={info(){},warn(){},error(){}};
  const cfg={sheetId:'mock',tabs:{messages:'Messaggi',contacts:'Rubrica'},timezone:'Europe/Rome',
    maxLateMs:10800000,dryRun:false,delayMinMs:0,delayMaxMs:0};
  const sheet=new GoogleSheet(cfg,log,{credentialsJson:'{"client_email":"test@example.invalid","private_key":"fake"}',sheetsOnly:true});
  const journal=new Map(), calls={read:[],write:[]}, sent=[];
  const state={get:id=>journal.get(id),set:(id,patch)=>journal.set(id,{...journal.get(id),...patch})};
  const wa={isReady:()=>true,waitReady:async()=>true,selfJid:async()=>'self@test.invalid',sendText:async(_,text)=>sent.push(text)};
  let time=Date.UTC(2026,11,30,9,1);
  sheet.budget.now=()=>time;
  sheet.budget.wait=async ms=>{time+=ms};
  const client=await sheet.authClient.getClient();
  const request=client.request.bind(client);
  client.request=async opts=>{
    const write=/:(batchUpdate|batchUpdateByDataFilter)$/.test(String(opts.url));
    calls[write?'write':'read'].push(time);
    return request(opts);
  };
  await new Scheduler({sheet,log,cfg,wa,state,now:()=>time,sleep:async()=>{}}).tick();
  assert.equal(refs.size,0);
  assert.equal(new Set(sent).size,20);
  assert.ok(rows.every(row=>row[3]==='INVIATO'));
  assert.equal(calls.read.length,122);
  assert.equal(calls.write.length,80);
  assert.equal(sheet.metrics.reads,calls.read.length);
  assert.equal(sheet.metrics.writes,calls.write.length);
  assert.equal(sheet.metrics.errors,0);
  assert.equal(sheet.metrics.retries,0);
  for(const times of Object.values(calls))
    for(let i=48;i<times.length;i++)assert.ok(times[i]-times[i-48]>=60000);
});

// 500 is a direct recipient cell, not a change to the 256-member catalog limit.
for(const size of [100,250,500])test('ripresa sotto carico: '+size+' destinatari diretti',async t=>{
  const {GoogleSheet}=await import('../../../wa-scheduler/src/sheet.js');
  const {Scheduler}=await import('../../../wa-scheduler/src/scheduler.js');
  const {createBlobJournal}=await import('../blob-journal.mjs');
  const recipients=Array.from({length:size},(_,i)=>(390000000000+i)+'@s.whatsapp.net');
  const rows=[['30/12/2026 10:00',recipients.map(jid=>'+'+jid.split('@')[0]).join(';'),'test','','','id','']];
  const refs=spreadsheet(t,rows,{},[]);
  const log={info(){},warn(){},error(){}};
  const cfg={sheetId:'mock',tabs:{messages:'Messaggi',contacts:'Rubrica'},timezone:'Europe/Rome',
    maxLateMs:10800000,dryRun:false,delayMinMs:3000,delayMaxMs:8000,continueAfterTimeBudget:true,
    reportClaimFailures:true,eligible:()=>true};
  const sheet=new GoogleSheet(cfg,log,{credentialsJson:'{"client_email":"test@example.invalid","private_key":"fake"}',sheetsOnly:true});
  const blobs=memory(), key=Buffer.alloc(32,1), sent=[];
  const wa={isReady:()=>true,waitReady:async()=>true,lookupNumber:async d=>d+'@s.whatsapp.net',sendText:async jid=>sent.push(jid)};
  let time=Date.UTC(2026,11,30,9,1), runs=0;
  sheet.budget.now=()=>time;
  sheet.budget.wait=async ms=>{time+=ms};
  while(rows[0][3]!=='INVIATO'){
    assert.ok(++runs<=6);
    const start=time;
    const state=createBlobJournal({blobs,key,dryRun:false});
    const scheduler=new Scheduler({sheet,log,cfg,wa,state,now:()=>time,rand:()=>5500,
      sleep:async ms=>{time+=ms;if(time-start>=720000)scheduler.stopping=true}});
    await Promise.all([scheduler.tick(),scheduler.tick()]);
    assert.equal(refs.size,0);
    assert.deepEqual(sent,recipients.slice(0,sent.length));
    assert.equal(Object.keys((await state.get('id')).sent).length,sent.length);
  }
  assert.deepEqual(sent,recipients);
  assert.equal(runs,Math.ceil(size/131));
  assert.equal(sheet.metrics.writes,6*(runs-1)+4);
  t.diagnostic(JSON.stringify({size,runs,...sheet.metrics}));
});

for(const event of ['edit','replace','suspendEdit','move','duplicate','cancel','pause','uncertain','interrupted']){
  test('riferimento temporaneo durante il trasporto: '+event,async t=>{
    const {GoogleSheet}=await import('../../../wa-scheduler/src/sheet.js');
    const {Scheduler}=await import('../../../wa-scheduler/src/scheduler.js');
    const original=['30/12/2026 10:00','Me stesso','test','','','id',''];
    const rows=[original];
    const refs=spreadsheet(t,rows,{},[]);
    const cfg={sheetId:'mock',tabs:{messages:'Messaggi',contacts:'Rubrica'},timezone:'Europe/Rome',
      maxLateMs:10800000,dryRun:false,delayMinMs:0,delayMaxMs:0,reportClaimFailures:true};
    const log={info(){},warn(){},error(){}};
    const sheet=new GoogleSheet(cfg,log,{credentialsJson:'{"client_email":"test@example.invalid","private_key":"fake"}',sheetsOnly:true});
    let journal={},calls=0;
    const state={get:()=>structuredClone(journal),set:(_,patch)=>{
      if(event==='interrupted' && patch.sent?.['Me stesso'])throw Error('arresto');
      journal={...journal,...structuredClone(patch)};
    }};
    const wa={isReady:()=>true,waitReady:async()=>true,selfJid:async()=>'self@test.invalid',sendText:async()=>{
      calls++;
      if(event==='edit')original[2]='Nuovo';
      if(event==='replace')original.splice(1,4,'Altro','Nuovo','DA INVIARE','');
      if(event==='suspendEdit'){original[2]='Nuovo';original[3]='SOSPESO';}
      if(event==='move')rows.unshift(['','','','INVIATO','storico','altro']);
      if(event==='duplicate')rows.push([...original]);
      if(event==='cancel')original[3]='ANNULLATO';
      if(event==='pause')original[3]='SOSPESO';
      if(event==='uncertain')throw Error('Timed Out');
    }};
    const run=()=>new Scheduler({sheet,log,cfg,wa,state,now:()=>Date.UTC(2026,11,30,9,1)}).tick();
    if(event==='duplicate')await assert.rejects(run(),{code:'SHEET_RESULT'});
    else if(event==='interrupted')await assert.rejects(run(),/arresto/);
    else await run();
    assert.equal(refs.size,0);
    if(event==='duplicate'){
      assert.equal(rows[1][3],'IN INVIO');
      rows.pop();
    }
    await run();
    assert.equal(calls,1);
    assert.equal(refs.size,0);
    if(event==='move')assert.equal(rows[0][4],'storico');
    if(event==='cancel'||event==='pause')assert.match(original[4],/Già inviato a: Me stesso/);
    if(['edit','replace','suspendEdit'].includes(event)){
      assert.equal(original[2],'Nuovo');
      assert.match(original[4],/versione precedente/);
      assert.equal(journal.finalStatus,'INVIATO');
    }
    assert.equal(original[3],({edit:'BLOCCATO',replace:'BLOCCATO',suspendEdit:'SOSPESO',pause:'SOSPESO',move:'INVIATO',duplicate:'INVIATO',cancel:'ANNULLATO',
      uncertain:'DA VERIFICARE',interrupted:'DA VERIFICARE'})[event]);
  });
}
