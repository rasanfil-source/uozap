import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import { createDashboard,sampleRows } from '../src/dashboard.js';
import { State } from '../src/state.js';
import { formatLocal,parseSheetDate } from '../src/util.js';

const cfg = t => {
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'ritmo-ui-'));
  t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true,maxRetries:3}));
  return {dataDir,timezone:'Europe/Rome',maxLateMs:7200000,dryRun:true,sheetId:'fake-sheet'};
};
async function fixture(t,options={}) {
  const app=await createDashboard({cfg:options.cfg??cfg(t),demo:true,...options});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>app.server.close(resolve)));
  const base=`http://127.0.0.1:${app.server.address().port}`;
  return {...app,base,request:(url,init={})=>fetch(base+url,{...init,headers:{'X-WA-Client':'dashboard','Content-Type':'application/json',...(options.token?{Authorization:`Bearer ${options.token}`}:{ }),...init.headers}})};
}
test('demo: serve interfaccia e dati fittizi, senza credenziali',async t=>{
  const f=await fixture(t);const page=await f.request('/');assert.equal(page.status,200);assert.match(await page.text(),/Ogni messaggio/);const state=await(await f.request('/api/state')).json();assert.equal(state.demo,true);assert.equal(state.ready,false);assert.equal(state.rows.length,7);assert.equal(state.sheetUrl,null);
});
test('demo: crea messaggio e ripete lo stesso ID senza duplicarlo',async t=>{
  const f=await fixture(t),id=crypto.randomUUID();const payload={id,date:formatLocal(Date.now()+3600000,'Europe/Rome').slice(0,16),to:'Gruppo prova',text:'Messaggio fittizio'};
  for(let i=0;i<2;i++)assert.equal((await f.request('/api/messages',{method:'POST',body:JSON.stringify(payload)})).status,200);
  const state=await(await f.request('/api/state')).json();assert.equal(state.rows.filter(r=>r.id===id).length,1);
});
test('demo: date passate, testo vuoto e date ambigue rifiutate',async t=>{
  const f=await fixture(t);
  const year=new Date().getUTCFullYear()+1;
  const sunday=31-new Date(Date.UTC(year,9,31)).getUTCDay();
  for(const payload of [{date:'01/01/2020 10:00',text:'x'},{date:sunday+'/10/'+year+' 02:30',text:'x'},{date:formatLocal(Date.now()+3600000,'Europe/Rome').slice(0,16),text:''}])assert.equal((await f.request('/api/messages',{method:'POST',body:JSON.stringify({id:crypto.randomUUID(),to:'Prova',...payload})})).status,400);
});
test('demo: conferma per destinatario con codice, rifiuta codice vecchio',async t=>{
  const f=await fixture(t);assert.equal((await f.request('/api/messages/demo-2/decision',{method:'POST',body:JSON.stringify({decision:'RICEVUTO',code:'bad'})})).status,400);
  assert.equal((await f.request('/api/messages/demo-2/decision',{method:'POST',body:JSON.stringify({decision:'RICEVUTO',code:'abcd1234'})})).status,200);
  const state=await(await f.request('/api/state')).json();assert.equal(state.rows.find(r=>r.id==='demo-2').status,'DA INVIARE');
});
test('protezione origine e DNS rebinding: richieste estranee bloccate',async t=>{
  const f=await fixture(t);
  assert.equal((await f.request('/api/state',{headers:{Origin:'https://evil.example'}})).status,403);
  const status=await new Promise(resolve=>{http.get(f.base+'/api/state',{headers:{Host:'evil.example','X-WA-Client':'dashboard'}},res=>{res.resume();resolve(res.statusCode);});});
  assert.equal(status,403);
  assert.equal((await fetch(f.base+'/api/state')).status,403);
});
test('risorse statiche: CSP restrittiva e nessuna esposizione di file privati',async t=>{
  const f=await fixture(t);const response=await f.request('/');assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  for(const resource of ['/.env','/secrets/service-account.json','/data/state.json'])assert.equal((await f.request(resource)).status,404);
});
test('dashboard reale: token richiesto prima di leggere il foglio',async t=>{
  let reads=0;const token='test-token-'.repeat(5);const sheet={async readMessages(){reads++;return {rows:[]};},async readRubrica(){return new Map();}};
  const f=await fixture(t,{demo:false,token,sheet});assert.equal((await f.request('/api/state',{headers:{Authorization:'Bearer wrong'}})).status,401);assert.equal(reads,0);assert.equal((await f.request('/api/state')).status,200);assert.equal(reads,1);
});
test('append reale con risposta persa non viene ritentata automaticamente',async t=>{
  let appends=0;const token='test-token-'.repeat(5),settings=cfg(t);const sheet={async readMessages(){return {rows:[]};},async readRubrica(){return new Map();},async appendMessage(){appends++;throw new Error('risposta persa');}};
  const f=await fixture(t,{demo:false,cfg:settings,token,sheet});const payload={id:crypto.randomUUID(),date:formatLocal(Date.now()+3600000,'Europe/Rome').slice(0,16),to:'Prova',text:'Test'};
  for(let i=0;i<2;i++)assert.equal((await f.request('/api/messages',{method:'POST',body:JSON.stringify(payload)})).status,400);
  assert.equal(appends,1);assert.ok(new State(path.join(settings.dataDir,'dashboard-requests.json')).get(payload.id));
});

test('una modifica non confermata da Fogli non produce una conferma locale',async t=>{
  const row={id:'a',to:'prova',text:'demo',status:'ERRORE'};
  let attempts=0;
  const sheet={readMessages:async()=>({rows:[row]}),async update(id,patch,expected){
    attempts++;assert.equal(expected.status,'ERRORE');return false;
  }};
  const f=await fixture(t,{demo:false,token:'a'.repeat(48),sheet});
  const retry=()=>f.request('/api/messages/a/retry',{method:'POST',body:'{}'});
  assert.match((await (await retry()).json()).error,/Orario non valido/);
  row.date='01/01/2020 10:00';
  assert.match((await (await retry()).json()).error,/ritardo massimo/);
  assert.equal(attempts,0);
  row.date=formatLocal(Date.now(),'Europe/Rome').slice(0,16);
  const result=await retry();
  assert.equal(result.status,400);
  assert.match((await result.json()).error,/aggiorna/i);
  row.status='SIMULATO';
  assert.equal((await retry()).status,400);
  assert.equal(attempts,1);
});

test('dashboard e worker in modalità diverse bloccano le modifiche locali',async t=>{
  const settings=cfg(t);
  settings.dryRun=false;
  fs.writeFileSync(path.join(settings.dataDir,'runtime.json'),JSON.stringify({updatedAt:Date.now(),dryRun:true,ready:true}));
  let writes=0;
  const sheet={readMessages:async()=>({rows:[]}),appendMessage:async()=>{writes++}};
  const f=await fixture(t,{demo:false,token:'a'.repeat(48),cfg:settings,sheet});
  const payload={id:crypto.randomUUID(),date:formatLocal(Date.now()+3600000,settings.timezone),to:'Prova',text:'Fittizio'};
  const r=await f.request('/api/messages',{method:'POST',body:JSON.stringify(payload)});
  assert.equal(r.status,400);
  assert.match((await r.json()).error,/Modalità diverse/);
  assert.equal(writes,0);
});

test('risposta persa e contenuto cambiato non producono un falso successo',async t=>{
  const rows=[],settings=cfg(t);
  const sheet={readMessages:async()=>({rows}),readRubrica:async()=>new Map(),
    appendMessage:async row=>{rows.push({...row,status:''});throw Error('risposta persa')}};
  const f=await fixture(t,{cfg:settings,demo:false,token:'a'.repeat(48),sheet});
  const data={date:formatLocal(Date.now()+3600000,settings.timezone),to:'Mario',text:'Prima',id:crypto.randomUUID()};
  const send=patch=>f.request('/api/messages',{method:'POST',body:JSON.stringify({...data,...patch})});
  assert.equal((await send()).status,400);
  assert.equal((await send({text:'Dopo'})).status,400);
  assert.equal((await send({to:'Anna'})).status,400);
  assert.equal((await send()).status,200);
  assert.equal(rows.length,1);
  fs.writeFileSync(path.join(settings.dataDir,'runtime.json'),JSON.stringify({updatedAt:Date.now(),dryRun:true,ready:true,stopping:true}));
  const state=await(await f.request('/api/state')).json();
  assert.equal(state.ready,false);
  assert.equal(state.workerAlive,false);
  assert.equal(state.stopping,true);
});

test('il processo della dashboard non stampa il segreto neppure al primo avvio',async t=>{
  const {spawn}=await import('node:child_process');
  const {fileURLToPath}=await import('node:url');
  const {once}=await import('node:events');
  const dir=cfg(t).dataDir;
  const keyFile=path.join(dir,'mock.json');
  fs.writeFileSync(keyFile,JSON.stringify({project_id:'fake',client_email:'mock@example.test',private_key:'fake'}));
  const port=http.createServer();
  port.listen(0,'127.0.0.1');await once(port,'listening');
  const uiPort=String(port.address().port);
  await new Promise(resolve=>port.close(resolve));
  for(let n=0;n<2;n++){
    const proc=spawn(process.execPath,[fileURLToPath(new URL('../src/dashboard.js',import.meta.url))],{
      env:{...process.env,DATA_DIR:dir,GOOGLE_KEY_FILE:keyFile,UI_PORT:uiPort,SHEET_ID:'fake'}
    });
    let logs='',started=false;
    const timer=setTimeout(()=>proc.kill(),6000);
    for(const stream of [proc.stdout,proc.stderr])stream.on('data',chunk=>{
      logs+=chunk;
      if(!started && logs.includes('127.0.0.1:'+uiPort)){started=true;setTimeout(()=>proc.kill(),100)}
    });
    await once(proc,'close');clearTimeout(timer);
    assert.ok(started);
    const token=fs.readFileSync(path.join(dir,'dashboard-token'),'utf8').trim();
    assert.ok(token.length>=32);
    assert.ok(!logs.includes(token),'il token è finito nei log');
  }
});

test('le note private di H restano fuori dalla risposta della dashboard',async t=>{
  const sheet={readMessages:async()=>({rows:[{id:'uno',date:'01/01/2027 10:00',text:'Ciao',to:'A',status:'',pollCell:'riservato'}]}),readRubrica:async()=>new Map()};
  const app=await fixture(t,{demo:false,sheet,token:'a'.repeat(64)});
  const response=await app.request('/api/state');
  assert.equal(response.status,200);
  assert.doesNotMatch(await response.text(),/pollCell|riservato/);
});

test('il pensionamento blocca anche una dashboard già aperta',async t=>{
  const settings=cfg(t);let writes=0;
  const sheet={readMessages:async()=>({rows:[]}),appendMessage:async()=>writes++};
  const f=await fixture(t,{cfg:settings,demo:false,sheet,token:'a'.repeat(64)});
  fs.writeFileSync(path.join(settings.dataDir,'retired.json'),'{}');
  for(const endpoint of ['','/abc/decision','/abc/retry']){
    const res=await f.request('/api/messages'+endpoint,{method:'POST',body:JSON.stringify({id:crypto.randomUUID(),date:formatLocal(Date.now()+3600000,'Europe/Rome'),to:'A',text:'demo'})});
    assert.match((await res.json()).error,/disattivata/);
  }
  assert.equal(writes,0);
});

test('demo coerente al mattino e alla sera anche al cambio ora',()=>{
  const zone='Europe/Rome';
  for(const hour of [0,6,17,22]){
    const now=Date.UTC(2027,9,31,hour);
    for(const row of sampleRows(zone,now)){
      const when=parseSheetDate(row.date,zone);
      assert.ok(when);
      if(row.status==='DA INVIARE')assert.ok(when>now);
      if(row.status==='DA VERIFICARE')assert.ok(when<=now);
    }
  }
});

test('worker fermo conserva ultimo ciclo della stessa modalità',async t=>{
  const settings=cfg(t),lastCompleted=Date.now()-200000;
  fs.writeFileSync(path.join(settings.dataDir,'runtime.json'),JSON.stringify({updatedAt:lastCompleted,lastCompleted,dryRun:true,ready:true}));
  const sheet={readMessages:async()=>({rows:[]}),readRubrica:async()=>new Map()};
  const f=await fixture(t,{demo:false,token:'a'.repeat(48),cfg:settings,sheet});
  const data=await (await f.request('/api/state')).json();
  assert.equal(data.lastCompleted,lastCompleted);
  assert.equal(data.ready,false);
  assert.equal(data.workerAlive,false);
});
