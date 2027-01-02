import test from 'node:test';
import assert from 'node:assert/strict';
import {plan,schedule,execute,reset,snapshot,summary,diagnosis} from '../economy.mjs';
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
test('1440 minuti di guasto: quattro avvii, attese 5, 15 e 30, riarmo esplicito',async t=>{
 const r=rig(t),at=[];
 for(let i=0;i<1440;i++){
   await r.tick();await r.run(()=>{at.push(i);throw Error('WhatsApp scollegato')});r.advance(1);
 }
 assert.deepEqual(at,[0,5,20,50]);assert.equal(r.reads,4);assert.ok(r.state().stop);
 assert.equal(r.state().reason,'WHATSAPP_SCOLLEGATO');
 assert.equal(await reset(r.db),true);await r.tick();assert.equal(r.jobs.length,5);
 assert.equal(await reset(r.db),false);
});
test('timer simultanei e riconsegne del medesimo lavoro',async t=>{
 const r=rig(t);let hits=0;
 await Promise.all([r.tick(),r.tick()]);assert.equal(r.jobs.length,1);
 await Promise.all([r.run(()=>hits++),r.run(()=>hits++)]);await r.run(()=>hits++);
 assert.equal(hits,1);assert.ok(!('hash' in summary(r.state())));
});
test('nessun avanzamento isola la riga senza fermare il ciclo',async t=>{
 const r=rig(t);
 for(let i=0;i<100;i++){await r.tick();await r.run(()=>{});r.advance(1)}
 assert.equal(r.jobs.length,4);assert.equal(r.state().reason,'RIGHE_INVARIATE');assert.ok(!r.state().stop);
 assert.deepEqual(summary(r.state()).isolated,[2]);
});
test('pausa, cambio modalità e coda vuota',async t=>{
 const r=rig(t);r.cfg.paused=true;await r.tick();assert.equal(r.reads,0);
 r.cfg.paused=false;await r.tick();r.cfg.dryRun=false;let n=0;await r.run(()=>n++);assert.equal(n,0);
 r.values=[];await r.tick();assert.equal(r.jobs.length,1);
});
test('guasti lettura e mancata accettazione',async t=>{
 const r=rig(t);r.read=()=>{throw Error('Google')};await r.tick();assert.equal(r.state().failures,1);
 r.advance(5);r.read=()=>r.values;r.send=()=>({status:500});await r.tick();assert.equal(r.state().failures,2);
 r.advance(15);await r.tick();assert.equal(r.state().failures,3);r.advance(30);await r.tick();assert.ok(r.state().stop);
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

test('righe già segnalate non fermano le nuove programmazioni',async t=>{
  const r=rig(t), [valid]=r.values;
  r.values=[
    [...valid.slice(0,3),'','⚠ ID duplicato: controlla','dup'],
    [...valid.slice(0,3),'INVIATO','',' dup '],
    [valid[0],';','test','','⚠ manca il destinatario','bad'],
    [valid[0],'demo','test','','⚠ sondaggio non valido','poll-test','','{'],
    ['','','','IN INVIO','','vuota']
  ];
  for(let i=0;i<30;i++){await r.tick();r.advance(1)}
  assert.equal(r.jobs.length,0);
  r.values.push(valid);
  await r.tick();assert.equal(r.jobs.length,1);
  await r.run(()=>{valid[3]='INVIATO'});
  await r.tick();assert.deepEqual(r.state(),{});
  r.values.splice(1,1);
  await r.tick();assert.equal(r.jobs.length,2);
});
test('prenotazione fallita distinta da righe invariate',async t=>{
  const r=rig(t);await r.tick();
  await r.run(()=>{throw Object.assign(Error('privato'),{code:'SHEET_CLAIM'})});
  assert.equal(r.state().reason,'PRENOTAZIONE_FOGLIO');
  r.advance(5);await r.tick();assert.equal(r.jobs.length,2);
});
test('sveglia spostata, anticipata e cancellata senza avviare WhatsApp',async t=>{
  const r=rig(t), now=Date.now();
  r.values[0][0]='24/12/2026 14:30';
  assert.equal(await r.tick(),now+810*60000);
  r.values[0][0]='24/12/2026 01:10';
  assert.equal(await r.tick(),now+10*60000);
  r.values=[]; assert.equal(await r.tick(),0);
  assert.equal(r.jobs.length,0);
});
test('un ID fermo non rallenta un invio nuovo e segue la riga dopo il riordino',async t=>{
  const r=rig(t), times=[];
  for(let i=0;i<55;i++){
    if(i===2 || i===52)r.values.unshift(['24/12/2026 00:00','demo','nuovo','','','id'+i]);
    await r.tick();
    await r.run(eligible=>{
      if(eligible({id:'abc'}))times.push(i);
      if(i===2 || i===52){
        assert.ok(eligible({id:'id'+i}));
        assert.ok(!eligible({id:'abc'}));
        r.values[0][3]='INVIATO';
      }
    });
    r.advance(1);
  }
  assert.deepEqual(times,[0,5,20,50]);
  assert.deepEqual(summary(r.state()).isolated,[4]);
  assert.ok(await reset(r.db));
});
test('scrittura esito non confermata: isola il problema sulla riga, senza interruzione globale',async t=>{
  const r=rig(t);await r.tick();
  await r.run(()=>{throw Object.assign(Error('contenuto riservato'),{code:'SHEET_RESULT'})});
  await r.tick();
  assert.equal(r.state().reason,'ESITO_FOGLIO');
  assert.equal(summary(r.state()).stop,false);
  assert.equal(summary(r.state()).waiting[0].row,2);
  assert.equal(r.jobs.length,1);
});

test('una pausa tra prenotazione e avvio non riarma righe isolate',async t=>{
  const r=rig(t);
  for(const d of [5,15,30,1]){await r.tick();await r.run(()=>{});r.advance(d)}
  await r.tick();
  assert.deepEqual(summary(r.state()).isolated,[2]);
  r.values.push([r.values[0][0],'altro','test','','','seconda']);
  await r.tick();
  r.cfg.paused=true;
  await r.run(()=>assert.fail('avvio durante la pausa'));
  r.cfg.paused=false;
  await r.tick();
  assert.deepEqual(r.state().batch.map(x=>x.row),[3]);
  assert.deepEqual(summary(r.state()).isolated,[2]);
});

test('un cambio modalità non riapre una riga isolata, anche tra lavoro e consuntivo',()=>{
  const now=Date.UTC(2026,11,24), rows=[['24/12/2026 00:00','demo','ciao','','','abc']];
  const live={dryRun:false}, sim={dryRun:true};
  const {key}=plan(rows,live,{},now).batch[0];
  const state={retries:{[key]:{row:2,count:3,next:now}},completed:[key],at:now};
  const switched=plan(rows,sim,state,now);
  assert.deepEqual(switched.batch,[]);
  assert.deepEqual(summary(switched).isolated,[2]);
  assert.deepEqual(plan(rows,live,switched,now).batch,[]);
});

test('rinvio di una riga manuale appena identificata',async t=>{
  const r=rig(t);
  r.values[0][5]='';
  await r.tick();
  await r.run(eligible=>{
    assert.ok(eligible({row:2,id:''}));
    eligible.defer({row:2,batchRow:2,id:'nuovo'});
  });
  assert.deepEqual(r.state().completed,[]);
});

test('il tempo di compilazione sopravvive al controllo, nessun dato sensibile',async t=>{
  const r=rig(t);r.cfg.dryRun=false;r.values=[['','privato','']];
  const start=Date.now();
  assert.equal(await r.tick(),start+120000);assert.equal(r.jobs.length,0);
  assert.doesNotMatch(JSON.stringify(r.state()),/privato/);
  r.advance(1);assert.equal(await r.tick(),start+120000);
  r.advance(1);await r.tick();assert.equal(r.jobs.length,1);
});
test('avviso scritto toglie il tentativo e lascia la prossima sveglia valida',async t=>{
  const r=rig(t);r.values[0][2]='';
  await r.tick();await r.run(()=>{r.values[0][4]='⚠ manca il testo'});
  r.values.push(['24/12/2026 11:00','nome','futuro','','','futuro']);
  await r.tick();assert.deepEqual(r.state(),{next:Date.now()+600000*60});
  assert.equal(diagnosis({code:'SHEET_NOTE'}),'NOTA_FOGLIO');
});
test('dopo isolamento è ammesso solo il controllo scadenza, una volta',async t=>{
  const r=rig(t);
  for(const d of [5,15,30,1]){await r.tick();await r.run(()=>{});r.advance(d)}
  await r.tick();assert.equal(r.jobs.length,4);r.advance(180);
  await r.tick();assert.equal(r.jobs.length,5);
  await r.run(eligible=>assert.equal(eligible.expiryOnly({id:'abc'}),true));
  await r.tick();assert.equal(r.jobs.length,5);
});

test('IN INVIO dopo quattro errori rilegge solo il registro ogni mezz’ora',async t=>{
  const r=rig(t);r.values[0][3]='IN INVIO';
  for(const d of [5,15,30,29]){
    await r.tick();await r.run(()=>{throw Object.assign(Error(),{code:'SHEET_RESULT'})});r.advance(d);
  }
  await r.tick();assert.equal(r.jobs.length,4);
  r.advance(1);await r.tick();assert.equal(r.jobs.length,5);
  await r.run(eligible=>assert.ok(eligible.recoverOnly({id:'abc'})));
  await r.tick();assert.equal(r.jobs.length,5);
});

test('conferma tardiva: il rinvio della verifica non riattiva subito la stessa riga',async t=>{
  const r=rig(t);
  r.values[0][0]='23/12/2026 23:00';
  for(const d of [5,15,30,71]){await r.tick();await r.run(()=>{});r.advance(d)}
  let checks=0;
  for(let n=0;n<12*61;n++){
    await r.tick();
    await r.run(eligible=>{
      assert.ok(eligible.expiryOnly({id:'abc'}));
      checks++;
      if(n<12*60)eligible.defer({id:'abc'});
      else r.values[0][3]='SCADUTO';
    });
    r.advance(1/12);
  }
  assert.equal(checks,3);
  assert.equal(r.jobs.length,7);
  assert.equal(r.values[0][3],'SCADUTO');
});
