import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {EventEmitter} from 'node:events';

test('adattatore cloud con socket fittizio, isolamento gruppi e conferme di testo, file e sondaggi',async t=>{
  const calls=[];
  let fetches=0,confirm=true,refusal,subject='Prova';
  const fake=({auth})=>{
    const ev=new EventEmitter(),ws=new EventEmitter();
    queueMicrotask(()=>ev.emit('connection.update',{connection:'open'}));
    return {ev,ws,end(){},groupFetchAllParticipating:async()=>{
      fetches++;
      return [{id:auth.creds.me.id+'-group',subject}];
    },async sendMessage(jid,body,{messageId}){
      calls.push([jid,body]);
      if(!confirm)return;
      queueMicrotask(()=>ws.emit('CB:ack,class:message',{attrs:{id:messageId,...(refusal?{error:refusal}:{})}}));
      return {key:{id:messageId}};
    }};
  };
  globalThis.testSocket=fake;
  const mock='export const makeWASocket=globalThis.testSocket, jidNormalizedUser=id=>id,generateMessageIDV2=()=>crypto.randomUUID();';
  const hooks=registerHooks({resolve(s,c,next){
    return s==='@whiskeysockets/baileys'?{shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(mock)}:next(s,c)
  }});
  t.after(()=>{hooks.deregister();delete globalThis.testSocket});
  const {cloudWhatsApp}=await import('../cloud-whatsapp.mjs');
  const open=id=>cloudWhatsApp({restore:async()=>({creds:{me:{id}},keys:{}})},async()=>{});
  subject='Vecchio';
  const previous=open('first');
  assert.equal((await previous.findGroups('Vecchio')).length,1);
  await previous.close();
  subject='Prova';
  const first=cloudWhatsApp({restore:async()=>({creds:{me:{id:'first'}},keys:{}})},async()=>{throw Error('sheet')});
  await assert.rejects(first.sendText('a','x'),e=>e.definitelyNotSent===true);
  await first.prepare();
  assert.equal((await first.findGroups('prova'))[0].id,'first-group');
  assert.deepEqual(await first.findGroups('Vecchio'),[]);
  await first.close();
  const second=open('second');
  await second.prepare();
  assert.equal((await second.findGroups('prova'))[0].id,'second-group');
  await second.findGroups('prova');
  assert.equal(fetches,3);
  await second.sendText('a','ciao');
  await second.sendText('b','foto',{type:'image/png',buffer:Buffer.from('test')});
  await second.sendText('c','file',{type:'application/pdf',name:'test.pdf',buffer:Buffer.from('file')});
  await second.sendPoll('d',{name:'Domanda',values:['A','B']});
  assert.equal(calls[0][1].text,'ciao');
  assert.equal(calls[1][1].image.toString(),'test');
  assert.equal(calls[2][1].fileName,'test.pdf');
  assert.equal(calls[3][1].poll.name,'Domanda');
  for(refusal of ['463','479'])await assert.rejects(second.sendText('a','x'),{ackError:refusal});
  confirm=false;
  await assert.rejects(second.sendPoll('d',{}),/Conferma/);
  await assert.rejects(second.sendText('e','x'),/Conferma/);
  await second.close();
  await assert.rejects(second.sendText('e','x'),e=>e.definitelyNotSent===true);
});
