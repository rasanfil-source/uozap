import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {sendConfirmed} from '../src/ack.js';

const event='CB:ack,class:message';
for (const mode of ['early','late','wrong-id','wrong-ack','missing','hung','463','479','close','disconnect','error-update','throw']) {
  test('conferma server e pulizia: '+mode, async()=>{
    const ws=new EventEmitter(),ev=new EventEmitter();
    let calls=0, expire, cleared=false;
    const ack=(id='expected',error)=>ws.emit(event,{attrs:{id,error}});
    const existing=()=>{};
    ws.on(event,existing);
    const socket={ws,ev,sendMessage(jid,payload,{messageId}){
      calls++;
      assert.equal(messageId,'expected');
      if(mode==='throw')throw Error('socket');
      if(mode==='hung')return new Promise(()=>{});
      if(mode==='early'||mode==='wrong-id')ack();
      return {key:{id:mode==='wrong-id'?'different':messageId}};
    }};
    const pending=sendConfirmed(socket,'expected','fake',{text:'test'},{
      timeoutMs:40,setTimer(fn){expire=fn;return 1},clearTimer(){cleared=true}
    });
    let outcome='waiting';
    const result=pending.then(()=>outcome='ok',e=>outcome=e.ackError||e.message);
    await new Promise(resolve=>setImmediate(resolve));
    if(mode==='late')ack();
    if(mode==='wrong-ack')ack('unrelated');
    if(mode==='463'||mode==='479')ack('expected',mode);
    if(mode==='close')ws.emit('close');
    if(mode==='disconnect')ev.emit('connection.update',{connection:'close'});
    if(mode==='error-update')ev.emit('messages.update',[{key:{id:'expected'},update:{status:0,messageStubParameters:['479']}}]);
    if(['wrong-ack','missing','hung'].includes(mode)){
      assert.equal(outcome,'waiting');expire();
    }
    await result;
    if(['early','late'].includes(mode))assert.equal(outcome,'ok');
    else assert.notEqual(outcome,'ok');
    if(['463','479'].includes(mode))assert.equal(outcome,mode);
    if(mode==='error-update')assert.equal(outcome,'479');
    assert.deepEqual(ws.listeners(event),[existing]);
    assert.equal(ws.listenerCount('close'),0);assert.equal(ev.eventNames().length,0);
    assert.equal(calls,1);assert.ok(cleared);
    const saved=outcome;ack();assert.equal(outcome,saved);
  });
}

test('Baileys installato conserva l’ID ma restituisce un messaggio locale ancora PENDING',async()=>{
  const {generateMessageIDV2,generateWAMessageFromContent,proto}=await import('@whiskeysockets/baileys');
  const userJid='123@s.whatsapp.net';
  for(const jid of ['456@s.whatsapp.net','111@g.us']){
    const messageId=generateMessageIDV2(userJid);
    const msg=generateWAMessageFromContent(jid,{conversation:'demo'},{messageId,userJid});
    assert.equal(msg.key.id,messageId);
    assert.equal(msg.status,proto.WebMessageInfo.Status.PENDING);
  }
});
