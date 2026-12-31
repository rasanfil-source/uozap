import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHmac} from 'node:crypto';
import {verifyMachine} from '../machine-auth.mjs';
test('Apps Script: firma, sostituzione, annullamento, recupero dopo errore',()=>{
  const key='e'.repeat(64), alarms=new Set();
  let seq=0;
  const props=new Map([['RITMO_ALARM_KEY',key],['RITMO_ENGINE_URL','https://test.netlify.app']]);
  let next=Date.now()+3600000, calls=0;
  const api={
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    Utilities:{computeHmacSha256Signature:(msg,k)=>[...createHmac('sha256',k).update(msg).digest()]},
    ContentService:{createTextOutput:s=>s},
    UrlFetchApp:{fetch(url,opt){
      calls++;
      assert.ok(verifyMachine(new Request(url,opt),'',key));
      return {getContentText:()=>JSON.stringify({next})};
    }},
    ScriptApp:{getProjectTriggers:()=>[...alarms],deleteTrigger:t=>alarms.delete(t),
      newTrigger:name=>({timeBased:()=>({at:d=>({create:()=>{
        const uid=String(++seq);
        const trigger={getUniqueId:()=>uid,getHandlerFunction:()=>name,time:+d};
        alarms.add(trigger);
        return trigger;
      }})})})}
  };
  vm.runInNewContext(readFileSync(new URL('../alarm-script/Code.gs',import.meta.url),'utf8'),api);
  for(const contents of ['{','null','[]'])assert.doesNotThrow(()=>api.doPost({postData:{contents}}));
  const stamp=String(Date.now()), send=signature=>api.doPost({postData:{contents:JSON.stringify({stamp,signature})}});
  assert.equal(send('bad'),'denied');assert.equal(calls,0);
  assert.equal(send(createHmac('sha256',key).update('refresh:'+stamp).digest('hex')),'ok');
  assert.equal([...alarms][0].time,next);
  next-=60000;api.svegliaRitmo();assert.equal(alarms.size,1);assert.equal([...alarms][0].time,next);
  next=0;api.svegliaRitmo();assert.equal(alarms.size,0);
  next=-1;assert.throws(()=>api.svegliaRitmo());assert.equal(alarms.size,1);
});

function rig(){
  let now=Date.UTC(2027,0,23,9), seq=0, next=now+60000, offline=false, quota=false;
  const props=new Map([['RITMO_ENGINE_URL','https://engine-test.netlify.app']]);
  const triggers=new Set(), messages=[];
  const script={
    Date:class extends Date {static now(){return now}},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    PropertiesService:{getScriptProperties:()=>({
      getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)
    })},
    ScriptApp:{getProjectTriggers:()=>[...triggers],deleteTrigger:t=>triggers.delete(t),
      newTrigger:name=>({timeBased:()=>({at:d=>({create(){
        if(quota)throw Error('quota');
        const uid=String(++seq);
        const t={getUniqueId:()=>uid,getHandlerFunction:()=>name,time:+d};
        triggers.add(t);
        return t;
      }})})})},
    UrlFetchApp:{fetch(){
      if(offline)throw Error('offline');
      return {getContentText:()=>JSON.stringify({next})};
    }}
  };
  vm.runInNewContext(readFileSync(new URL('../alarm-script/Code.gs',import.meta.url),'utf8'),script);
  script.mac_=()=> 'test';
  script.avvisa_=e=>messages.push(e);
  return {script,props,triggers,now,messages,first:()=>[...triggers][0],
    advance:ms=>now+=ms,set:t=>next=t,offline:v=>offline=v,quota:v=>quota=v,
    edit:()=>script.modificaRitmo({changeType:'INSERT_ROW'})};
}

test('modifiche ripetute e guasto prima di un invio imminente conservano il trigger',()=>{
  const r=rig();
  r.edit();
  const first=r.first();
  for(let i=0;i<50;i++)r.edit();
  r.offline(true);
  for(let i=0;i<3;i++){r.advance(5000);assert.throws(r.edit,/offline/)}
  assert.equal(r.triggers.size,1);
  assert.equal(r.first(),first);
  assert.equal(first.time,r.now+60000);
  r.offline(false);
  r.set(r.now+3600000);
  r.edit();
  assert.equal(r.triggers.size,1);
  assert.equal(r.first().time,r.now+3600000);
  r.set(0);r.edit();
  assert.equal(r.triggers.size,0);
  assert.ok(!r.props.has('RITMO_NEXT_TRIGGER'));
});

test('guasto prolungato: nessuno slittamento e riarmo dopo ogni scatto',()=>{
  const r=rig();
  r.set(r.now+3600000);r.edit();
  r.offline(true);
  assert.throws(r.edit,/offline/);
  const retry=r.first();
  r.advance(10000);assert.throws(r.edit,/offline/);
  assert.equal(r.first(),retry);
  for(let i=1;i<=12;i++){
    assert.equal(r.first().time,r.now+i*300000);
    const triggerUid=r.first().getUniqueId();
    r.advance(i===1?290000:300000);
    assert.throws(()=>r.script.svegliaRitmo({triggerUid}),/offline/);
    assert.equal(r.triggers.size,1);
    assert.notEqual(r.first().getUniqueId(),triggerUid);
  }
  r.offline(false);r.set(0);r.edit();
  assert.equal(r.triggers.size,0);
});

test('trigger anticipato, mancante o scaduto non è riutilizzato',()=>{
  const r=rig();r.edit();
  const prior=r.first();
  r.script.svegliaRitmo({triggerUid:prior.getUniqueId()});
  assert.notEqual(r.first(),prior);
  r.triggers.clear();r.edit();
  assert.equal(r.triggers.size,1);
  r.advance(61000);r.offline(true);
  assert.throws(r.edit,/offline/);
  assert.equal(r.first().time,r.now+361000);
});

test('migrazione: conserva la sveglia ignota durante il guasto e pulisce al recupero',()=>{
  const r=rig();r.edit();
  const old=r.first();
  r.props.delete('RITMO_NEXT_TRIGGER');
  r.offline(true);
  for(let i=0;i<8;i++)assert.throws(r.edit,/offline/);
  assert.ok(r.triggers.has(old));
  assert.equal(r.triggers.size,2);
  r.offline(false);r.edit();
  assert.equal(r.triggers.size,1);
  assert.equal(r.first().time,r.now+60000);
});

test('quota trigger esaurita: nessuna cancellazione preventiva',()=>{
  const r=rig();r.edit();
  const prior=r.first();
  r.set(r.now+30000);r.quota(true);
  assert.throws(r.edit,/quota/);
  assert.equal(r.first(),prior);
  r.quota(false);r.edit();
  assert.equal(r.triggers.size,1);
  assert.equal(r.first().time,r.now+30000);
});

test('il timer normale è quello della politica cloud, il minuto richiede una scelta esplicita',async()=>{
  const {safetyCron}=await import('../timing.mjs');
  const {config}=await import('../engine-functions/clock.mjs');
  assert.equal(config.schedule,safetyCron);
  const deploy=readFileSync(new URL('../../deploy-ritmo.ps1',import.meta.url),'utf8');
  assert.match(deploy,/if\(\$MinuteFallback\)\s*\{\s*\[System.IO.File\]::WriteAllText\(\$clockPath/);
  assert.match(deploy,/\$MinuteFallback -and \(\$AlarmReady/);
  assert.match(deploy,/finally \{\s*if \(\$entered\).*\s+if \(\$stage\).*Remove-Item -LiteralPath \$stage/);
  assert.ok(deploy.indexOf('stage-release.mjs')<deploy.indexOf('WriteAllText'));
  assert.ok(deploy.includes("$project=Join-Path $stage 'deployment/netlify-probe'"));
});

test('proprietà non scrivibile: evita accumuli e recupera al ripristino',()=>{
  const r=rig();
  const original=r.script.PropertiesService;
  r.script.PropertiesService={getScriptProperties:()=>({
    ...original.getScriptProperties(),setProperty(){throw Error('proprietà')}
  })};
  for(let i=0;i<5;i++){
    assert.throws(r.edit,/proprietà/);
    assert.equal(r.triggers.size,1);
  }
  r.script.PropertiesService=original;
  r.edit();
  assert.equal(r.triggers.size,1);
  assert.equal(r.first().time,r.now+60000);
  assert.equal(JSON.parse(r.props.get('RITMO_NEXT_TRIGGER')).id,r.first().getUniqueId());
});

test('la pulizia riprova dopo un errore senza toccare i trigger del foglio',()=>{
  const r=rig();r.edit();
  const onEdit={getHandlerFunction:()=> 'modificaRitmo'};
  r.triggers.add(onEdit);
  const remove=r.script.ScriptApp.deleteTrigger;
  r.script.ScriptApp.deleteTrigger=()=>{throw Error('offline')};
  r.set(r.now+120000);r.edit();
  assert.equal(r.triggers.size,3);
  r.script.ScriptApp.deleteTrigger=remove;
  r.edit();
  assert.equal(r.triggers.size,2);
  r.set(0);r.edit();
  assert.deepEqual([...r.triggers],[onEdit]);
});

test('motore offline e quota trigger esaurita non sopprimono la notifica',()=>{
  const r=rig();
  r.offline(true);r.quota(true);
  assert.throws(r.edit,/offline/);
  assert.equal(r.messages[0].events[0].id,'offline');
  assert.doesNotThrow(()=>r.script.modificaRitmo());
});

test('motore raggiungibile, errore trigger preserva gli avvisi originali',()=>{
  const r=rig();
  r.quota(true);
  r.script.UrlFetchApp.fetch=()=>({getContentText:()=>JSON.stringify({
    next:r.now+60000,alerts:{events:[{id:'one',status:'DA VERIFICARE'}],complete:true}
  })});
  assert.throws(r.edit,/quota/);
  assert.deepEqual([...r.messages[0].events].map(e=>e.status),['DA VERIFICARE','SVEGLIA NON PROGRAMMATA']);
});
test('risposta malformata distinta dal motore offline',()=>{
  const r=rig();
  r.script.UrlFetchApp.fetch=()=>({getContentText:()=>'{}'});
  assert.throws(r.edit,/Risposta/);
  assert.equal(r.messages[0].events[0].id,'response');
  assert.equal(r.first().time,r.now+300000);
});
