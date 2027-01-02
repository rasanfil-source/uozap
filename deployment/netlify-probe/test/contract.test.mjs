import test from 'node:test';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
test('timer, dispatch firmato, blocco e riarmo dal pannello con Fogli offline',async t=>{
  const data=new Map([['settings',{paused:false,dryRun:true}]]);
  let version=0,now=Date.UTC(2026,11,24),starts=0,boot=0;
  t.mock.method(Date,'now',()=>now);
  Object.assign(process.env,{RITMO_MACHINE_KEY:'a'.repeat(64),RITMO_SESSION_KEY:'b'.repeat(64),RITMO_OWNER_EMAIL:'test@example.invalid',RITMO_PANEL_ORIGIN:'https://test.invalid',RITMO_ENGINE_URL:'https://engine-test.netlify.app',SHEET_ID:'mock'});
  globalThis.memory={get:k=>data.get(k),getWithMetadata:k=>data.has(k)?{data:data.get(k),etag:String(version)}:null,
    set(k,v,opt){return this.setJSON(k,v,opt)},
    setJSON(k,v,opt){
      if((opt?.onlyIfNew && data.has(k))||(opt?.onlyIfMatch && opt.onlyIfMatch!==String(version)))return {modified:false};
      if(k==='automatic-v1')version++;
      data.set(k,v);return {modified:true}
    }};
  globalThis.rows=()=>[['24/12/2026 00:00','demo','ciao','','','abc']];
  globalThis.work=()=>{starts++;throw Error('WhatsApp scollegato')};
  let appends=0;
  globalThis.append=()=>{appends++};
  const mocks={'../../../wa-scheduler/src/sheet.js':'export class GoogleSheet{async appendMessage(){globalThis.append()}}','@netlify/blobs':'export const getStore=()=>globalThis.memory;export const listStores=async()=>({stores:globalThis.stores})','qrcode':'export default {}',
    'pino':'export default ()=>({})','@whiskeysockets/baileys':'export const BufferJSON={}',
    '../lite-sheet.mjs':"export const sheetValues=async(env,range)=>range==='Rubrica!A2:B'?[['Alfa','1'],[' Alfa ','1'],[],['Beta','2'],['Dup','3'],['dup','4'],['Vuoto'],['A; B','x'],['3331234567','y'],['Me stesso','z']]:globalThis.rows()",
    './lite-sheet.mjs':'export const sheetValues=async()=>globalThis.rows()',
    '../run-sheet-tick.mjs':'export const runSheetTick=()=>globalThis.work()'};
  const hooks=registerHooks({resolve(s,c,next){
    return Object.hasOwn(mocks,s)?{shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(mocks[s])}:next(s,c)
  }});
  t.after(()=>hooks.deregister());
  const {sessionStore}=await import('../engine-state.mjs');
  globalThis.stores=['ritmo-control'];
  await assert.rejects(sessionStore(),/RITMO_SESSION_STORE/);
  globalThis.stores.push('first-session','second-session');
  await assert.rejects(sessionStore(),/RITMO_SESSION_STORE/);
  globalThis.stores.pop();
  assert.equal(await sessionStore(),globalThis.memory);
  const api=(await import('../panel-functions/ritmo-api.mjs')).default;
  const routes={};
  for(const name of ['control','bootstrap','clock','dispatch-background','wake'])routes[name]=(await import('../engine-functions/'+name+'.mjs')).default;
  const {queueInfo}=await import('../engine-functions/control.mjs');
  const decision=["2026-01-01 10:00","A","B","DA VERIFICARE","","file-x","ALLEGATO:file-x"];
  assert.equal(queueInfo([decision]).count,0);
  decision[6]=" RICEVUTO 1234abcd ";
  assert.equal(queueInfo([decision]).count,1);
  assert.ok((await import("../pending-work.mjs")).needsWork([decision]));
  assert.equal(queueInfo([['31/02/2026 10:00','a','text'],['01/01/2026 10:00','a','text']]).due,1);
  const site={url:process.env.RITMO_ENGINE_URL};
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url==='https://script.google.com/macros/s/test/exec'){
      await new Promise(resolve=>setTimeout(resolve,3000));
      return new Response('ok');
    }
    const req=new Request(url,opts),name=new URL(url).pathname.split('/').pop();
    assert.equal(new URL(url).origin,site.url);
    if(name==='bootstrap')boot++;
    if(name==='dispatch-background'){
      await routes[name](req.clone());await routes[name](req);return new Response(null,{status:202})
    }
    return routes[name](req,{site})
  });
  const call=(value,origin='https://test.invalid')=>api(new Request('https://test.invalid/',{method:value?'POST':'GET',headers:{origin},body:JSON.stringify(value)}),{user:{email:'test@example.invalid'}});
  for(let i=0;i<60;i++){await routes.clock(null,{site});now+=60000}
  assert.equal(starts,4);
  globalThis.rows=()=>{throw Error('offline')};
  const info=await (await call()).json();
  assert.ok(info.sheetError && info.economy.stop);assert.equal(info.economy.reason,'WHATSAPP_SCOLLEGATO');
  const url=site.url+'/.netlify/functions/wake';
  const {signedHeaders}=await import('../machine-auth.mjs');
  const previous=process.env.RITMO_ALARM_KEY;
  t.after(()=>{if(previous===undefined)delete process.env.RITMO_ALARM_KEY;else process.env.RITMO_ALARM_KEY=previous});
  process.env.RITMO_ALARM_KEY='c'.repeat(64);
  const wake=key=>routes.wake(new Request(url,{method:'POST',headers:signedHeaders(key,'POST','/.netlify/functions/wake')}),{site});
  assert.equal((await wake(process.env.RITMO_MACHINE_KEY)).status,404);
  const alarm=await (await wake(process.env.RITMO_ALARM_KEY)).json();
  assert.equal(alarm.next,0);
  assert.equal((await (await call()).json()).alarm.lastWake,now);
  const light=await (await call({action:'pair-status'})).json();
  assert.equal(light.pairing.status,'waiting');
  assert.equal(light.rows,undefined);
  assert.equal((await call({action:'add',date:'2020-12-29 12:00',to:'demo',text:'demo'})).status,400);
  assert.equal((await call({action:'save-list',name:'Demo',recipients:'+00000000'})).status,400);
  assert.equal(alarm.alerts.events[0].status,'SOSPENSIONE');
  assert.equal((await call({action:'reset-auto'},'https://wrong.invalid')).status,404);
  assert.equal((await call({action:'reset-auto'})).status,200);
  assert.equal((await call({action:'reset-auto'})).status,400);
  const draft={action:'add',requestId:'00000000-0000-4000-8000-000000000001',date:'27/12/2026 15:00',to:'demo',text:'demo'};
  assert.equal((await call({...draft,to:';;;'})).status,400);
  const {revision}=await import('../sheet-lists.mjs');
  const numbers=['+393331234567'];
  data.set('lists',{Coro:numbers,Altra:numbers});
  const remove={action:'delete-list',name:'Coro',revision:revision(numbers)};
  assert.equal((await call({...remove,revision:'old'})).status,409);
  assert.equal((await call(remove)).status,200);
  assert.deepEqual(data.get('lists'),{Altra:numbers});
  data.set('lists',{_sheetId:123});
  assert.equal((await call(remove)).status,409);
  data.delete('lists');
  const oldUrl=process.env.RITMO_ALARM_URL;
  process.env.RITMO_ALARM_URL='https://script.google.com/macros/s/test/exec';
  try {
    const saved=await call(draft);
    assert.equal(saved.status,200);
    assert.equal((await saved.json()).alarmOk,true);
  } finally {
    if(oldUrl===undefined)delete process.env.RITMO_ALARM_URL;
    else process.env.RITMO_ALARM_URL=oldUrl;
  }
  assert.equal((await call(draft)).status,409);
  assert.equal(appends,1);
  const mobile=(value,key='')=>api(new Request('https://test.invalid/',{
    method:value?'POST':'GET',headers:{origin:'https://test.invalid','x-ritmo-view':'app','x-ritmo-add':key},
    body:JSON.stringify(value)
  }),{user:{email:'test@example.invalid'}});
  assert.equal((await (await mobile()).json()).pairing,undefined);
  assert.equal((await mobile({action:'pair'})).status,400);
  assert.deepEqual(await (await mobile({action:'directory'})).json(),{names:['Alfa','Beta']});
  const message={...draft,requestId:undefined};
  assert.equal((await mobile(message)).status,400);
  assert.equal((await mobile(message,'a'.repeat(32))).status,200);
  assert.equal((await mobile(message,'a'.repeat(32))).status,409);
  assert.equal(appends,2);
  assert.equal(boot,1);assert.equal(starts,4);
});
test('Fogli usa JWT con autorizzazione limitata e senza retry SDK',async t=>{
  const hooks=registerHooks({resolve(s,c,next){
    if(s!=='@googleapis/sheets')return next(s,c);
    return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('export const auth={JWT:class{constructor(options){this.options=options}}};export const sheets=cfg=>cfg;')}
  }});
  t.after(()=>hooks.deregister());
  const {GoogleSheet}=await import('../../../wa-scheduler/src/sheet.js');
  const sheet=new GoogleSheet({}, {},{credentialsJson:JSON.stringify({client_email:'test@example.invalid',private_key:'mock'}),sheetsOnly:true});
  assert.deepEqual(sheet.api.auth.options.scopes,['https://www.googleapis.com/auth/spreadsheets']);
  assert.equal(sheet.api.retry,false);
  assert.equal(sheet.api.auth,await sheet.authClient.getClient());
});

test('migrazione simulata conserva allegati, liste e richieste senza copiare la coda attiva',async t=>{
  const stores=new Map();
  function store({name,siteID}){
    const key=siteID+'/'+name;
    if(!stores.has(key))stores.set(key,new Map());
    const values=stores.get(key);
    return {
      async get(k){return values.get(k)??null},
      async set(k,v,options){
        if(!options?.onlyIfNew || values.has(k))return {modified:false};
        values.set(k,v);return {modified:true};
      },
      async setJSON(k,v){values.set(k,v)},
      async *list(){yield {blobs:[...values.keys()].map(key=>({key}))}}
    };
  }
  const old=process.env.RITMO_SESSION_STORE;
  process.env.RITMO_SESSION_STORE='test-session';
  globalThis.migrationStore=store;
  const mocks={
    './netlify-admin.mjs':"export const token='fake',panelId='source'",
    './netlify-probe/node_modules/@netlify/blobs/dist/main.js':'export const getStore=globalThis.migrationStore',
    'node:fs/promises':"export const readFile=async()=>JSON.stringify({id:'destination'})"
  };
  const hooks=registerHooks({resolve(s,c,next){
    if(c.parentURL?.includes('/migrate-engine.mjs')){
      if(!Object.hasOwn(mocks,s))throw Error('Import inatteso');
      return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(mocks[s])};
    }
    return next(s,c);
  }});
  t.after(()=>{
    hooks.deregister();delete globalThis.migrationStore;
    if(old===undefined)delete process.env.RITMO_SESSION_STORE;else process.env.RITMO_SESSION_STORE=old;
  });
  const from=name=>store({siteID:'source',name});
  const to=name=>store({siteID:'destination',name});
  const entries=[['test-session','sessions/ritmo'],['ritmo-attachments','file-test'],
    ['ritmo-control','lists'],['ritmo-control','drafts/test'],['ritmo-message-journal','entry']];
  for(const [name,key] of entries)await from(name).set(key,'sample',{onlyIfNew:true});
  const binary=Uint8Array.from([0,2,255,1,127,0]).buffer;
  await from('ritmo-attachments').set('file-binary',binary,{onlyIfNew:true});
  await from('ritmo-control').setJSON('automatic-v1',{phase:'running'});
  await import('../../migrate-engine.mjs?mock');
  assert.deepEqual(await to('ritmo-attachments').get('file-binary'),binary);
  for(const [name,key] of entries)assert.equal(await to(name).get(key),'sample');
  assert.equal(await to('ritmo-control').get('automatic-v1'),null);
  assert.deepEqual(await to('ritmo-control').get('settings'),{paused:true,dryRun:true});
  await from('ritmo-control').setJSON('lists','different');
  await assert.rejects(import('../../migrate-engine.mjs?conflict'),/nessuna sovrascrittura/);
  assert.equal(await to('ritmo-control').get('lists'),'sample');
});

test('Fogli cloud separa gli appunti dalla coda e protegge le righe sondaggio',async()=>{
  const {messageRows}=await import('../lite-sheet.mjs');
  const r=['2026-01-01 10:00','A','test','','','id','','privato'];
  const header=[...Array(7),'Appunti'];
  const rows=messageRows([header,r,[...r.slice(0,5),'poll-x','','privato']]);
  assert.equal(rows.length,2);
  assert.equal(rows[0][7],'');
  assert.throws(()=>JSON.parse(rows[1][7]));
  assert.doesNotMatch(JSON.stringify(rows),/privato/);
});
