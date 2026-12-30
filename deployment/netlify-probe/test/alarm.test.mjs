import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHmac} from 'node:crypto';
import {verifyMachine} from '../machine-auth.mjs';
test('Apps Script: firma, sostituzione, annullamento, recupero dopo errore',()=>{
  const key='e'.repeat(64), alarms=new Set();
  let next=Date.now()+3600000, calls=0;
  const api={
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='RITMO_ALARM_KEY'?key:'https://test.netlify.app'})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    Utilities:{computeHmacSha256Signature:(msg,k)=>[...createHmac('sha256',k).update(msg).digest()]},
    ContentService:{createTextOutput:s=>s},
    UrlFetchApp:{fetch(url,opt){
      calls++;
      assert.ok(verifyMachine(new Request(url,opt),'',key));
      return {getContentText:()=>JSON.stringify({next})};
    }},
    ScriptApp:{getProjectTriggers:()=>[...alarms],deleteTrigger:t=>alarms.delete(t),
      newTrigger:name=>({timeBased:()=>({at:d=>({create:()=>alarms.add({getHandlerFunction:()=>name,time:+d})})})})}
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
