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
    '../lite-sheet.mjs':"export const sheetValues=async(env,range)=>range==='Rubrica!A2:A'?[['Alfa'],[' Alfa '],[],['Beta']]:globalThis.rows()",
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
  const site={url:process.env.RITMO_ENGINE_URL};
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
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
  assert.equal((await call(draft)).status,200);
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
