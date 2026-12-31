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
      if(body.caption==='upload interrotto')throw Object.assign(Error('Timeout upload'),{definitelyNotSent:true});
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
  const before=calls.length;
  await assert.rejects(second.sendText('a','upload interrotto',{type:'image/png',buffer:Buffer.from('test')}),
    e=>e.message==='Timeout upload' && !e.definitelyNotSent);
  assert.equal(calls.length,before+1);
  confirm=false;
  await assert.rejects(second.sendPoll('d',{}),/Conferma/);
  await assert.rejects(second.sendText('e','x'),/Conferma/);
  await second.close();
  await assert.rejects(second.sendText('e','x'),e=>e.definitelyNotSent===true);
});

test('salvataggi concorrenti della sessione conservano ordine e barriera di persistenza',async()=>{
  const {restoreBaileysAuth}=await import('../baileys-auth.mjs');
  const writes=[],waiting=[];
  const auth=await restoreBaileysAuth({initAuthCreds:()=>({}),store:{
    restore:async()=>null,persist:async state=>{
      writes.push(structuredClone(state));
      await new Promise(resolve=>waiting.push(resolve));
    }
  }});
  let done=false;
  const first=Array.from({length:10},(_,i)=>auth.state.keys.set({session:{id:i}}));
  const saved=Promise.all(first).then(()=>{done=true});
  await new Promise(setImmediate);
  assert.equal(writes.length,1);
  assert.equal(writes[0].keys.session.id,9);
  assert.equal(done,false);
  const second=auth.saveCreds({count:2});
  const remove=auth.state.keys.set({session:{id:null}});
  const read=auth.state.keys.get('session',['id']);
  assert.equal(writes.length,1);
  waiting.shift()();
  await saved;
  assert.equal(writes.length,2);
  assert.equal(writes[1].creds.count,2);
  assert.ok(!('id' in writes[1].keys.session));
  waiting.shift()();
  await Promise.all([second,remove,auth.flush()]);
  assert.deepEqual(Object.keys(await read),[]);
});

test('la perdita della scrittura blocca tutte le conferme e la chiusura segnala il guasto',async()=>{
  const {restoreBaileysAuth}=await import('../baileys-auth.mjs');
  let calls=0;
  const auth=await restoreBaileysAuth({initAuthCreds:()=>({}),store:{
    restore:async()=>null,persist:async()=>{calls++;throw Error('scrittura fallita')}
  }});
  await Promise.all([auth.saveCreds({}),auth.state.keys.set({}),auth.flush()].map(p=>assert.rejects(p,/fallita/)));
  await assert.rejects(auth.saveCreds({}),/fallita/);
  assert.equal(calls,1);
});

test('il percorso cloud di simulazione non importa il client locale né il QR da terminale',async()=>{
  const {readFileSync}=await import('node:fs');
  const source=path=>readFileSync(new URL(path,import.meta.url),'utf8');
  assert.match(source('../run-sheet-tick.mjs'),/src\/dry-run\.js/);
  assert.doesNotMatch(source('../run-sheet-tick.mjs')+source('../../../wa-scheduler/src/dry-run.js'),/src\/whatsapp\.js|@whiskeysockets|qrcode-terminal/);
  assert.doesNotMatch(source('../package.json')+source('../netlify.engine.toml'),/qrcode-terminal/);
  const version=path=>JSON.parse(source(path)).packages['node_modules/@whiskeysockets/baileys'].version;
  assert.equal(version('../package-lock.json'),version('../../../wa-scheduler/package-lock.json'));
});
