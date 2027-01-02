import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {incidents} from '../alerts.mjs';
import {maxLateMs,safetyMinutes,safetyCron} from '../timing.mjs';
import {Scheduler} from '../../../wa-scheduler/src/scheduler.js';

function setup(){
  const data=new Map(), mail=[];
  const script={
    PropertiesService:{getScriptProperties:()=>({
      getProperty:k=>data.get(k),setProperty:(k,v)=>data.set(k,v),deleteProperty:k=>data.delete(k)
    })},
    MailApp:{sendEmail:(...args)=>mail.push(args)},
    Session:{getEffectiveUser:()=>({getEmail:()=> 'owner@example.invalid'})}
  };
  vm.runInNewContext(readFileSync(new URL('../alarm-script/Code.gs',import.meta.url),'utf8'),script);
  return {script, mail, data};
}
const row=['2026-12-27 16:00','private contact','private text','SCADUTO','private note','private id'];
test('un unico avviso al proprietario, senza contenuto privato, anche dopo il riordino',()=>{
  const {script,mail}=setup();
  const state={stop:true,at:1,retries:{foo:{next:0,row:5},bar:{next:1,row:6}}};
  const alert=incidents([row],state);
  assert.doesNotMatch(JSON.stringify(alert),/private/);
  script.avvisa_(alert);
  script.avvisa_(incidents(undefined,state));
  script.avvisa_(incidents([[],row],state));
  assert.equal(mail.length,1);
  assert.equal(mail[0][0],'owner@example.invalid');
  assert.match(mail[0][2],/Riga 2 · SCADUTO/);
  assert.match(mail[0][2],/SOSPENSIONE/);
  assert.match(mail[0][2],/Riga 5 · TENTATIVI ESAURITI/);
  assert.doesNotMatch(mail[0][2],/Riga 6|private/);
  script.avvisa_(incidents([],{}));
  script.avvisa_(alert);
  assert.equal(mail.length,2);
});
test('avvisi per errori e incertezze, nessuna email per invii normali',()=>{
  const input=['ERRORE','DA VERIFICARE','PARZIALE','BLOCCATO','INVIATO','SIMULATO','DA INVIARE','IN INVIO'];
  assert.deepEqual(incidents(input.map(status=>[...row.slice(0,3),status]),{}).events.map(e=>e.status),input.slice(0,4));
});
test('se la posta fallisce, la notifica rimane da inviare e la sveglia imminente resta attiva',()=>{
  const {script,data}=setup();
  const next=Date.now()+10000, alarms=[];
  data.set('RITMO_ENGINE_URL','https://engine-test.netlify.app');
  script.LockService={getScriptLock:()=>({waitLock(){},releaseLock(){}})};
  script.mac_=()=> 'signature';
  script.UrlFetchApp={fetch:()=>({getContentText:()=>JSON.stringify({next,alerts:incidents([row],{})})})};
  script.imposta_=t=>alarms.push(t);
  script.MailApp.sendEmail=()=>{throw Error('quota')};
  script.svegliaRitmo();
  assert.deepEqual(alarms,[next]);
  assert.ok(!data.has('RITMO_SENT_ALERTS_0'));
  let count=0;
  script.MailApp.sendEmail=()=>count++;
  script.svegliaRitmo();script.svegliaRitmo();
  assert.equal(count,1);
});
test('limite cloud di tre ore, verifica ogni 30 minuti dopo la migrazione',async()=>{
  assert.equal(safetyCron,'*/30 * * * *');
  assert.equal(maxLateMs,180*60000);
  assert.ok(maxLateMs>=3*safetyMinutes*60000);
  const rows=[0,1].map((n)=>({row:n+2,id:'abc'+n,date:n?'29/12/2026 09:59':'29/12/2026 10:00',to:'123@g.us',text:'demo',status:'',note:''}));
  const journal=new Map(),sent=[];
  const sched=new Scheduler({
    sheet:{readMessages:async()=>({rows}),setIds:async()=>{},readRubrica:async()=>new Map(),
      update:async(id,v)=>{Object.assign(rows.find(r=>r.id===id),v);return true},
      get:async id=>rows.find(r=>r.id===id)},
    wa:{isReady:()=>true,waitReady:async()=>true,sendText:async jid=>sent.push(jid)},
    state:{get:id=>journal.get(id),set:(id,v)=>journal.set(id,{...journal.get(id),...v})},
    cfg:{timezone:'Europe/Rome',maxLateMs,dryRun:true}, log:{info(){},warn(){},error(){}},
    now:()=>Date.parse('2026-12-29T13:00:00+01:00')
  });
  await sched.tick();
  assert.equal(rows[0].status,'SIMULATO');
  assert.equal(rows[1].status,'SCADUTO');
  assert.equal(sent.length,1);
});
test('archivio lungo: un riepilogo, proprietà in blocchi e nessun duplicato',()=>{
  const {script,mail,data}=setup();
  const events=incidents(Array.from({length:501},(_,i)=>[...row.slice(0,5),String(i)]),{});
  script.avvisa_(events);script.avvisa_(events);
  assert.equal(mail.length,1);
  assert.match(mail[0][2],/Riga 502 /);
  assert.ok([...data.values()].every(s=>s.length<9000));
  script.avvisa_(incidents([],{}));
  assert.equal(data.size,2);
});

test('avviso manuale una sola volta, senza contenuto privato',()=>{
  const {script,mail}=setup();
  const data=incidents([['x','private','private','','⚠ private','id']],{});
  script.avvisa_(data);script.avvisa_(data);
  assert.equal(mail.length,1);
  assert.match(mail[0][2],/RIGA DA CONTROLLARE/);
  assert.doesNotMatch(mail[0][2],/private/);
});

test('due destinatari incerti consecutivi richiedono due avvisi senza dati personali', async()=>{
  const {script,mail}=setup();
  const r={row:2,id:'id',date:'29/12/2026 10:00',to:'1@g.us;2@g.us',text:'riservato',status:'',note:''};
  let st={};
  const worker=new Scheduler({
    sheet:{readMessages:async()=>({rows:[{...r}]}),get:async()=>({...r}),update:async(id,p)=>{Object.assign(r,p);return true}},
    wa:{isReady:()=>true,waitReady:async()=>true,sendText:async()=>{throw Error('timeout')}},
    state:{get:()=>structuredClone(st),set:(id,p)=>{st={...st,...structuredClone(p)}}},
    cfg:{timezone:'Europe/Rome',dryRun:false,maxLateMs},log:{info(){},warn(){},error(){}},
    now:()=>Date.parse('2026-12-29T10:00:00+01:00')
  });
  const wake=()=>script.avvisa_(incidents([[r.date,r.to,r.text,r.status,r.note,r.id,r.action]],{}));
  await worker.tick();wake();wake();
  assert.equal(mail.length,1);
  assert.equal(st.inflight,'1@g.us');
  r.action='RICEVUTO '+st.decisionCode;
  wake();
  await worker.tick();wake();wake();
  assert.equal(st.inflight,'2@g.us');
  assert.equal(mail.length,2);
  assert.doesNotMatch(JSON.stringify(mail),/riservato|@g\.us|RICEVUTO/);
});

test('una sola mail per una prenotazione bloccata anche dopo 18 controlli',()=>{
  const {script,mail}=setup();
  for(let count=1;count<=18;count++){
    script.avvisa_(incidents([['x','nome','testo','IN INVIO']],{retries:{key:{row:2,next:Date.now()+1,count}}}));
    assert.equal(mail.length,count>3?1:0);
  }
  assert.match(mail[0][2],/IN INVIO BLOCCATO/);
});

test('installazione GAS ripetibile, senza sovrascrivere titoli e dati',()=>{
  const {script}=setup(),tabs=new Map();
  const book={getSheetByName:n=>tabs.get(n),insertSheet(n){
    const rows=[],tab={rows,getLastRow:()=>rows.length,appendRow:r=>rows.push([...r])};
    tabs.set(n,tab);return tab;
  }};
  book.insertSheet('Rubrica').appendRow(['Nome personalizzato']);
  book.insertSheet('Messaggi');
  script.preparaSchedeRitmo_(book);
  script.preparaSchedeRitmo_(book);
  assert.equal(tabs.size,3);
  assert.equal(tabs.get('Messaggi').rows.length,1);
  assert.equal(tabs.get('Messaggi').rows[0][5],'ID');
  assert.equal(tabs.get('Gruppi').rows.length,1);
  assert.deepEqual(tabs.get('Rubrica').rows,[['Nome personalizzato']]);
});
