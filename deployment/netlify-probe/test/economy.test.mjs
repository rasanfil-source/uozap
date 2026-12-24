import test from 'node:test';
import assert from 'node:assert/strict';
import {schedule,execute,reset,snapshot,summary,diagnosis} from '../economy.mjs';
function rig(t){
  let record,ver=0,now=Date.UTC(2026,11,24),old=Date.now;
  Date.now=()=>now;t.after(()=>Date.now=old);
  const db={
    getWithMetadata:async()=>structuredClone(record),
    async setJSON(k,data,opt){
      if(k==='clock')return;
      if(opt.onlyIfNew?!!record:opt.onlyIfMatch!==record.etag)return {modified:false};
      record={data,etag:String(++ver)};return {modified:true}
    }};
  const cfg={paused:false,dryRun:true},jobs=[];
  const r={db,cfg,jobs,reads:0,values:[['24/12/2026 00:00','demo','ciao','','','abc']],
    state:()=>record?.data||{},advance:n=>now+=n*60000,
    read:async()=>{r.reads++;return r.values},send:async token=>{jobs.push(token);return {status:202}},
    tick:()=>schedule(db,cfg,r.read,r.send),run:(fn,token=jobs.at(-1))=>execute(db,token,cfg,fn)};
  return r;
}
test('1440 minuti di guasto: solo tre avvii, attese 5 e 15, riarmo esplicito',async t=>{
 const r=rig(t),at=[];
 for(let i=0;i<1440;i++){
   await r.tick();await r.run(()=>{at.push(i);throw Error('WhatsApp scollegato')});r.advance(1);
 }
 assert.deepEqual(at,[0,5,20]);assert.equal(r.reads,3);assert.ok(r.state().stop);
 assert.equal(r.state().reason,'WHATSAPP_SCOLLEGATO');
 assert.equal(await reset(r.db),true);await r.tick();assert.equal(r.jobs.length,4);
 assert.equal(await reset(r.db),false);
});
test('timer simultanei e riconsegne del medesimo lavoro',async t=>{
 const r=rig(t);let hits=0;
 await Promise.all([r.tick(),r.tick()]);assert.equal(r.jobs.length,1);
 await Promise.all([r.run(()=>hits++),r.run(()=>hits++)]);await r.run(()=>hits++);
 assert.equal(hits,1);assert.ok(!('hash' in summary(r.state())));
});
test('nessun avanzamento sul foglio ferma il ciclo',async t=>{
 const r=rig(t);
 for(let i=0;i<100;i++){await r.tick();await r.run(()=>{});r.advance(1)}
 assert.equal(r.jobs.length,3);assert.equal(r.state().reason,'RIGHE_INVARIATE');assert.ok(r.state().stop);
});
test('pausa, cambio modalità e coda vuota',async t=>{
 const r=rig(t);r.cfg.paused=true;await r.tick();assert.equal(r.reads,0);
 r.cfg.paused=false;await r.tick();r.cfg.dryRun=false;let n=0;await r.run(()=>n++);assert.equal(n,0);
 r.values=[];await r.tick();assert.equal(r.jobs.length,1);
});
test('guasti lettura e mancata accettazione',async t=>{
 const r=rig(t);r.read=()=>{throw Error('Google')};await r.tick();assert.equal(r.state().failures,1);
 r.advance(5);r.read=()=>r.values;r.send=()=>({status:500});await r.tick();assert.equal(r.state().failures,2);
 r.advance(15);await r.tick();assert.ok(r.state().stop);
});
test('scadenza di una prenotazione e token tardivo',async t=>{
 const r=rig(t);await r.tick();r.advance(3);await r.tick();let n=0;await r.run(()=>n++);assert.equal(n,0);assert.equal(r.state().failures,1);
});
test('elaborazione lunga non si sovrappone e la coda svuotata annulla i contatori',async t=>{
 const r=rig(t);await r.tick();await r.run(async()=>{r.advance(12);await r.tick()});
 assert.equal(r.jobs.length,1);r.values=[];await r.tick();assert.deepEqual((await snapshot(r.db)).state,{});
});
test('nessun testo privato in diagnostica',()=>{
 assert.equal(diagnosis(Error('dato privato'),'LAVORO'),'LAVORO');
});
