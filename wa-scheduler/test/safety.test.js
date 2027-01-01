import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once, EventEmitter } from 'node:events';
import { Scheduler } from '../src/scheduler.js';
import { State } from '../src/state.js';
import { acquireLock } from '../src/lock.js';
import { Coordinator, installationId } from '../src/coordinator.js';
import { loadConfig } from '../src/config.js';
import { WhatsApp, UncertainSendError } from '../src/whatsapp.js';
import { parseSheetDate } from '../src/util.js';

const quiet = { info() {}, warn() {}, error() {} };
const now = parseSheetDate('17/11/2026 10:00', 'Europe/Rome');
const cfg = { timezone:'Europe/Rome', maxLateMs:7200000, delayMinMs:0, delayMaxMs:0, defaultCountryCode:'39', dryRun:false };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(),'ritmo-safety-'));
function fixture() {
  const row={row:2,id:'row-1',date:'17/11/2026 10:00',to:'Mario; Anna; Luca',text:'Prova',status:'',note:'',action:''};
  const state=new State(path.join(temp(),'state.json'));
  const sheet={
    async readMessages(){return {rows:[{...row}]};},async setIds(){},async readRubrica(){return new Map([['mario','1@s.whatsapp.net'],['anna','2@s.whatsapp.net'],['luca','3@s.whatsapp.net']]);},
    async get(id){return id===row.id?{...row}:null;},async update(id,patch){if(id!==row.id)return false;Object.assign(row,patch);return true;},
  };
  const wa={sent:[], uncertain:true,isReady(){return true;},async waitReady(){return true;},
    async sendText(jid){this.sent.push(jid);if(jid==='2@s.whatsapp.net' && this.uncertain)throw new Error('conferma persa dopo accettazione');}};
  const scheduler = new Scheduler({sheet,state,wa,cfg,log:quiet,now:()=>now,sleep:async()=>{}});
  return {row,state,sheet,wa,scheduler};
}

test('conferma RICEVUTO: non duplica Anna e prosegue con Luca',async()=>{
  const f=fixture();await f.scheduler.tick();
  assert.deepEqual(f.wa.sent,['1@s.whatsapp.net','2@s.whatsapp.net']);
  const code=f.state.get(f.row.id).decisionCode;
  f.row.action=`RICEVUTO ${code}`;f.wa.uncertain=false;await f.scheduler.tick();
  assert.deepEqual(f.wa.sent,['1@s.whatsapp.net','2@s.whatsapp.net','3@s.whatsapp.net']);
  assert.equal(f.row.status,'INVIATO');assert.equal(f.row.action,'');
  assert.equal(f.state.get(f.row.id).decisions[0].recipient,'Anna');
});
test('conferma NON RICEVUTO: ritenta solo incerto e mancanti',async()=>{
  const f=fixture();await f.scheduler.tick();f.row.action=`NON RICEVUTO ${f.state.get(f.row.id).decisionCode}`;f.wa.uncertain=false;await f.scheduler.tick();
  assert.deepEqual(f.wa.sent,['1@s.whatsapp.net','2@s.whatsapp.net','2@s.whatsapp.net','3@s.whatsapp.net']);
});
test('scrivere INVIATO o DA INVIARE non scavalca una verifica incerta',async()=>{
  const f=fixture();await f.scheduler.tick();
  for(const status of ['INVIATO','DA INVIARE']){f.row.status=status;await f.scheduler.tick();assert.equal(f.row.status,'DA VERIFICARE');}
  assert.equal(f.wa.sent.length,2);
});
test('un codice di conferma vecchio non autorizza un nuovo invio',async()=>{
  const f=fixture();await f.scheduler.tick();f.row.action='RICEVUTO deadbeef';await f.scheduler.tick();assert.equal(f.wa.sent.length,2);assert.equal(f.row.status,'DA VERIFICARE');
});
test('riavvio con checkpoint in volo conserva destinatario e codice di verifica',async()=>{
  const f=fixture();f.state.set(f.row.id,{inflight:'Anna',inflightJid:'2@s.whatsapp.net',sent:{Mario:'ok'},jids:{'1@s.whatsapp.net':'Mario'},decisionCode:'1234abcd'});f.row.status='IN INVIO';await f.scheduler.tick();
  assert.equal(f.row.status,'DA VERIFICARE');assert.match(f.row.note,/Anna/);assert.match(f.row.note,/1234abcd/);assert.equal(f.wa.sent.length,0);
});
test('dopo conferma ricevuto un alias dello stesso JID viene saltato',async()=>{
  const f=fixture();f.row.to='Mario; Anna; Anna alias; Luca';const read=f.sheet.readRubrica;f.sheet.readRubrica=async()=>new Map([...await read(),['anna alias','2@s.whatsapp.net']]);await f.scheduler.tick();f.row.action=`RICEVUTO ${f.state.get(f.row.id).decisionCode}`;f.wa.uncertain=false;await f.scheduler.tick();assert.equal(f.wa.sent.filter(x=>x==='2@s.whatsapp.net').length,1);assert.equal(f.row.status,'INVIATO');
});
test('cambiare il testo sullo stesso ID dopo un invio blocca la riga',async()=>{
  const f=fixture();f.row.to='Mario';await f.scheduler.tick();f.row.text='Testo diverso';f.row.status='DA INVIARE';await f.scheduler.tick();assert.equal(f.row.status,'BLOCCATO');assert.equal(f.wa.sent.length,1);
});
test('cambiare la riga tra prenotazione e rilettura impedisce l\'invio',async()=>{
  const f=fixture();const old=f.sheet.get;f.sheet.get=async id=>{f.row.text='Modificato da un editor';return old(id);};await f.scheduler.tick();assert.equal(f.wa.sent.length,0);
});
test('checkpoint non salvabile prima della richiesta: nessun invio',async()=>{
  const f=fixture();const save=f.state.set.bind(f.state);f.state.set=(id,p)=>{if(p.inflight)throw Object.assign(new Error('disco pieno'),{fatal:true});save(id,p);};await assert.rejects(f.scheduler.tick(),/disco pieno/);assert.equal(f.wa.sent.length,0);
});
test('checkpoint dopo invio non salvabile: riavvio richiede verifica',async()=>{
  const f=fixture();f.row.to='Mario';const save=f.state.set.bind(f.state);f.state.set=(id,p)=>{if(p.sent?.Mario)throw Object.assign(new Error('disco pieno'),{fatal:true});save(id,p);};await assert.rejects(f.scheduler.tick(),/disco pieno/);f.state.set=save;await f.scheduler.tick();assert.equal(f.row.status,'DA VERIFICARE');assert.equal(f.wa.sent.length,1);
});
test('il registro corrotto resta intatto e blocca la partenza',()=>{
  const file=path.join(temp(),'state.json');fs.writeFileSync(file,'{guasto');assert.throws(()=>new State(file),/Registro illeggibile/);assert.equal(fs.readFileSync(file,'utf8'),'{guasto');
});
test('un registro JSON valido ma strutturalmente errato blocca gli invii',()=>{
  const file=path.join(temp(),'state.json');fs.writeFileSync(file,JSON.stringify({r:{sent:'dati errati'}}));assert.throws(()=>new State(file),/Registro illeggibile/);
});
test('vecchio checkpoint senza JID: nessuna conferma può dedurre il destinatario dalla rubrica attuale',async()=>{
  const f=fixture();f.state.set(f.row.id,{inflight:'Anna',sent:{Mario:'ok'},decisionCode:'1234abcd',finalStatus:'DA VERIFICARE'});f.row.status='DA VERIFICARE';f.row.action='RICEVUTO 1234abcd';await f.scheduler.tick();assert.equal(f.row.status,'DA VERIFICARE');assert.equal(f.wa.sent.length,0);assert.match(f.row.note,/vecchio registro/);
});
test('la memoria degli invii non scade dopo 120 giorni',()=>{
  const file=path.join(temp(),'state.json');fs.writeFileSync(file,JSON.stringify({old:{updatedAt:1,sent:{Mario:'ok'}}}));assert.equal(new State(file).get('old').sent.Mario,'ok');
});
test('identità persistente: perdere un registro richiede ripristino, non reinizializzazione',()=>{
  const dir=temp();const first=installationId(dir);assert.equal(installationId(dir),first);fs.unlinkSync(path.join(dir,'state.json'));assert.throws(()=>installationId(dir),/ripristina/);
});
test('soltanto false esatto abilita l\'invio',()=>{
  for(const value of [undefined,'','0','no','FALSE','False',' false ','true'])assert.equal(loadConfig({DRY_RUN:value}).dryRun,true);
  assert.equal(loadConfig({DRY_RUN:'false'}).dryRun,false);
});
test('DATA_DIR e chiave possono stare fuori dalla cartella sincronizzata del progetto',()=>{
  const directory = path.join(os.tmpdir(), 'ritmo-private');
  const config = loadConfig({DATA_DIR:directory, GOOGLE_KEY_FILE:path.join(directory,'service-account.json')});
  assert.equal(config.dataDir,directory);
  assert.equal(config.keyFile,path.join(directory,'service-account.json'));
});
test('date inesistenti, secondi invalidi e ora ambigua vengono rifiutati',()=>{
  for(const date of ['29/03/2026 02:30','25/10/2026 02:30','17/11/2026 10:00:99'])assert.equal(parseSheetDate(date,'Europe/Rome'),null);
});

function remote() {
  let document=null;let version=0;
  const failure=status=>Object.assign(new Error(`HTTP ${status}`),{response:{status}});
  return {request:async options=>{
    if(options.method==='GET'){if(!document)throw failure(404);return {data:structuredClone(document)};}
    if(options.method==='PATCH'){if(document)throw failure(409);document={...structuredClone(options.data),updateTime:String(++version)};return {data:document};}
    if(options.method==='DELETE'){if(options.params['currentDocument.updateTime']!==document?.updateTime)throw failure(409);document=null;return {data:{}};}
  },clear(){document=null;}};
}
const coordinator=(request,owner)=>new Coordinator({request,projectId:'test-project',sheetId:'test-sheet',ownerId:owner});
test('due server sullo stesso foglio: una sola assegnazione acquisibile',async()=>{
  const r=remote();const results=await Promise.allSettled([coordinator(r.request,'host-a').acquire(),coordinator(r.request,'host-b').acquire()]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
});
test('la stessa installazione riparte, un altro server resta bloccato',async()=>{
  const r=remote();await coordinator(r.request,'a').acquire();await coordinator(r.request,'a').acquire();await assert.rejects(coordinator(r.request,'b').acquire(),/altra installazione/);
});
test('un\'interruzione della rete non autorizza il secondo server',async()=>{
  const offline=async()=>{throw new Error('rete assente');};await assert.rejects(coordinator(offline,'a').acquire(),/rete assente/);await assert.rejects(coordinator(offline,'a').assert(),/rete assente/);
});
test('rilascio consentito solo al proprietario, trasferimento esplicito',async()=>{
  const r=remote();const a=coordinator(r.request,'a'),b=coordinator(r.request,'b');await a.acquire();await assert.rejects(b.release(),/proprietaria/);await a.release();await b.acquire();await assert.rejects(a.assert(),/bloccati/);
});

test('lock reale tra processi: blocca e si libera dopo terminazione improvvisa',async()=>{
  const dir=temp(), file=path.join(dir,'lock.sqlite');
  const script=`import {acquireLock} from ${JSON.stringify(new URL('../src/lock.js',import.meta.url).href)};acquireLock(process.argv[1]);console.log('LOCKED');setInterval(()=>{},1000);`;
  const child=spawn(process.execPath,['--input-type=module','-e',script,file],{stdio:['ignore','pipe','pipe']});
  try{await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('worker timeout')),10000);child.stdout.once('data',()=>{clearTimeout(timer);resolve();});child.once('error',reject);});assert.throws(()=>acquireLock(file),/già in esecuzione/);}
  finally{if(child.exitCode===null && child.signalCode===null){const exit=once(child,'exit');child.kill('SIGKILL');await exit;}}
  const release=acquireLock(file);release();
});

function adapter(options={}) {
  let time=1000, fail=false;
  const timers=new Map();let timerId=0;const sockets=[];
  const setTimer=(fn,ms)=>{const key=++timerId;timers.set(key,{fn,ms});return key;};
  const runtime={generateMessageIDV2:()=>'esito',jidNormalizedUser:id=>id,useMultiFileAuthState:async()=>{if(fail)throw new Error('apertura fallita');return {state:{creds:{registered:true}},saveCreds:async()=>{}};},fetchLatestBaileysVersion:async()=>({version:[1,2,3]}),Browsers:{ubuntu:()=>[]},DisconnectReason:{loggedOut:401,connectionReplaced:440,restartRequired:515},logger:{},qrcode:{generate(){}},makeWASocket:()=>{const socket={ws:new EventEmitter(),ev:new EventEmitter(),sendPresenceUpdate:async()=>{},sendMessage:options.sendMessage || (async()=>({})),end(){this.ev.emit('connection.update',{connection:'close'});},groupFetchAllParticipating:async()=>({g:{id:'g@g.us',subject:'Test',participants:[]}})};sockets.push(socket);return socket;}};
  const wa=new WhatsApp({dataDir:temp()},quiet,{runtime,now:()=>time,setTimeout:setTimer,clearTimeout:id=>timers.delete(id),sleep:async()=>{}});
  return {wa,timers,sockets,setTime:t=>time=t,setFail:v=>fail=v,async update(update){sockets.at(-1).ev.emit('connection.update',update);await new Promise(resolve=>setImmediate(resolve));},async timer(ms){const hit=[...timers].findLast(([,v])=>v.ms===ms);assert.ok(hit,`timer ${ms} atteso`);timers.delete(hit[0]);await hit[1].fn();}};
}
test('riconnessione: eccezione alla riapertura pianifica un altro tentativo con backoff',async()=>{
  const f=adapter();await f.wa.connect();await f.update({connection:'open'});f.setFail(true);await f.update({connection:'close'});await f.timer(1000);assert.ok([...f.timers.values()].some(t=>t.ms===2000));f.setFail(false);await f.timer(2000);assert.equal(f.sockets.length,2);await f.update({connection:'open'});assert.equal(f.wa.isReady(),true);await f.wa.close();
});
test('guardiano: tempo scollegato supera dieci minuti dopo abbinamento',async()=>{
  const f=adapter();await f.wa.connect();f.setTime(602000);assert.ok(f.wa.downForMs()>600000);await f.update({connection:'open'});assert.equal(f.wa.downForMs(),0);await f.wa.close();
});
test('logout 401 è fatale, senza ulteriori riconnessioni automatiche',async()=>{
  const f=adapter();let reason;f.wa.onFatal=m=>reason=m;await f.wa.connect();await f.update({connection:'close',lastDisconnect:{error:{output:{statusCode:401}}}});assert.match(reason,/scollegato/);assert.equal(f.timers.size,0);await f.wa.close();
});
test('arresto chiude i waiter e impedisce riconnessioni da eventi tardivi',async()=>{
  const f=adapter();await f.wa.connect();const ready=f.wa.waitReady(30000);await f.update({connection:'close'});await f.wa.close();assert.equal(await ready,false);assert.equal(f.timers.size,0);
});
test('errore prima dell\'invio: certamente non inviato',async()=>{
  const f=adapter();await f.wa.connect();await assert.rejects(f.wa.sendText('1@s.whatsapp.net','x'),e=>e.definitelyNotSent===true);await f.wa.close();
});
test('eccezione sincrona da sendMessage diventa esito incerto',async()=>{
  const f=adapter({sendMessage:()=>{throw new Error('errore socket');}});await f.wa.connect();await f.update({connection:'open'});await assert.rejects(f.wa.sendText('1@s.whatsapp.net','x'),UncertainSendError);await f.wa.close();
});
test('timeout dopo richiesta accettata diventa esito incerto',async()=>{
  const f=adapter({sendMessage:()=>new Promise(()=>{})});await f.wa.connect();await f.update({connection:'open'});const promise=f.wa.sendText('1@s.whatsapp.net','x');await new Promise(resolve=>setImmediate(resolve));const rejected=assert.rejects(promise,UncertainSendError);await f.timer(60000);await rejected;await f.wa.close();
});
test('la cache evita nuove richieste gruppi entro il giorno',async()=>{
  const f=adapter();await f.wa.connect();await f.update({connection:'open'});let calls=0;f.sockets[0].groupFetchAllParticipating=async()=>{calls++;return {g:{id:'g@g.us',subject:'Test',participants:[]}};};await f.wa.listGroups();await f.wa.listGroups();await f.wa.findGroups('Test');assert.equal(calls,1);await f.wa.close();
});

test('il worker locale richiede un ID messaggio come il motore cloud',async()=>{
  for(const result of [undefined,{}, {key:{id:'esito'}}]){
    const f=adapter({sendMessage:async()=>result});
    await f.wa.connect();
    await f.update({connection:'open'});
    try {
      const delivery=f.wa.sendText('1@s.whatsapp.net','test');
      if(result?.key?.id){
        f.sockets[0].ws.emit('CB:ack,class:message',{attrs:{id:'esito'}});
        await delivery;
      }
      else await assert.rejects(delivery,UncertainSendError);
    } finally {await f.wa.close()}
  }
});

test('il worker locale cambia identità e svuota la cache dei gruppi al cambio account',async()=>{
  const f=adapter();
  await f.wa.connect();
  f.sockets[0].user={id:'a@s.whatsapp.net'};
  await f.update({connection:'open'});
  assert.equal(await f.wa.selfJid(),'a@s.whatsapp.net');
  await f.wa.listGroups();
  await f.update({connection:'close'});
  await f.timer(1000);
  f.sockets[1].user={id:'b@s.whatsapp.net'};
  f.sockets[1].groupFetchAllParticipating=async()=>({b:{subject:'Secondo',id:'b@g.us'}});
  await f.update({connection:'open'});
  assert.equal(await f.wa.selfJid(),'b@s.whatsapp.net');
  assert.equal((await f.wa.listGroups())[0].id,'b@g.us');
  await f.wa.close();
});

test('gruppo noto oltre dieci minuti, ricerca mancante, rinomina e omonimo',async t=>{
  const f=adapter();await f.wa.connect();t.after(()=>f.wa.close());
  const sock=f.sockets[0];
  sock.user={id:'a@s.whatsapp.net'};
  await f.update({connection:'open'});
  let groups=[{id:'one@g.us',subject:'Test'}],reads=0;
  sock.groupFetchAllParticipating=async()=>{reads++;sock.ev.emit('groups.update',groups);return groups};
  await f.wa.findGroups('Test');
  f.setTime(602000);
  assert.equal((await f.wa.findGroups('test')).length,1);assert.equal(reads,1);
  await f.wa.findGroups('assente');await f.wa.findGroups('assente');assert.equal(reads,2);
  groups.push({id:'two@g.us',subject:'TEST'});
  sock.ev.emit('groups.upsert',groups);
  assert.equal((await f.wa.findGroups('Test')).length,2);
  groups[0]={id:'one@g.us',subject:'Nuovo'};sock.ev.emit('groups.update',[groups[0]]);
  assert.equal((await f.wa.findGroups('Nuovo'))[0].id,'one@g.us');
  f.setTime(87003000);await f.wa.findGroups('Nuovo');assert.equal(reads,5);
});

test('il riepilogo locale misura il registro senza dati personali né modifiche',async()=>{
  const {spawnSync}=await import('node:child_process');
  const dir=temp(), name=path.join(dir,'state.json');
  const raw=JSON.stringify({'privato':{inflight:'numero'},'segreto':{reservation:{}}});
  fs.writeFileSync(name,raw);
  const {fileURLToPath}=await import('node:url');
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/archive-stats.mjs',import.meta.url))],{encoding:'utf8',env:{...process.env,DATA_DIR:dir}});
  assert.equal(result.status,0);
  assert.doesNotMatch(result.stdout,/numero|privato|segreto/);
  const [live,sim]=result.stdout.trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(live,{file:'state.json',records:2,bytes:Buffer.byteLength(raw),uncertain:1,resumable:1});
  assert.equal(sim.missing,true);assert.equal(fs.readFileSync(name,'utf8'),raw);
});

test('release-owner da altra installazione non disattiva la macchina locale',async t=>{
  const dir=temp();
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const {spawnSync}=await import('node:child_process');
  const program=`
    import {registerHooks} from 'node:module';
    const mock="export class GoogleSheet{projectId='finto';async request(o){if(o.method!=='GET')throw Error('scrittura');return {data:{fields:{owner:{stringValue:'altra'}}}}}}";
    registerHooks({resolve(s,c,next){
      return s==='./sheet.js'?{shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(mock)}:next(s,c)
    }});
    await import('${new URL('../src/release-owner.js',import.meta.url).href}');
  `;
  const child=spawnSync(process.execPath,['--input-type=module','-e',program],{
    env:{...process.env,SHEET_ID:'finto',DATA_DIR:dir},encoding:'utf8',timeout:10000
  });
  assert.equal(child.status,1,child.stderr);
  assert.match(child.stderr,/Assegnazione del foglio assente o cambiata/);
  assert.ok(!fs.existsSync(path.join(dir,'retired.json')));
});
test('progetto Google opzionale e segnaposto non ammesso',()=>{
  assert.equal(loadConfig({GOOGLE_PROJECT_ID:''}).googleProjectId,'');
  assert.throws(()=>loadConfig({GOOGLE_PROJECT_ID:'your-google-project'}),/GOOGLE_PROJECT_ID/);
});

test('seriale a ridosso della mezzanotte arrotonda al giorno seguente',()=>{
  for(const n of [46000,46343,46344]){
    const next=parseSheetDate(n+1,'Europe/Rome');
    assert.ok(next);
    assert.equal(parseSheetDate(n+0.999999,'Europe/Rome'),next);
  }
});
