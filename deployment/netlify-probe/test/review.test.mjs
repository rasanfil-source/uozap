import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPatch} from '../review-row.mjs';
import {fingerprint} from '../../../wa-scheduler/src/scheduler.js';
import {validate,duplicate} from '../public/app/model.js';
const row={date:'2027-01-23 09:00',to:'Demo',text:'Ciao',status:'DA VERIFICARE',note:'RICEVUTO abcd1234',id:'abc',action:''};
const record={finalStatus:'DA VERIFICARE',fingerprint:fingerprint(row,'Europe/Rome'),inflight:'Demo',inflightJid:'demo',decisionCode:'abcd1234'};
const data={row:Object.values(row),choice:'RICEVUTO',code:'abcd1234'};
test('conferma solo la decisione attuale e la riga originale',()=>{
  for(const choice of ['RICEVUTO','NON RICEVUTO'])
    assert.deepEqual(reviewPatch(row,record,{...data,choice},false),{action:choice+' abcd1234'});
  for(const patch of [{code:'deadbeef'},{choice:'RIPRENDI'},{row:[]}])
    assert.equal(reviewPatch(row,record,{...data,...patch},false),null);
  for(const patch of [{action:'altro'},{text:'modificato'},{status:'ANNULLATO'}])
    assert.equal(reviewPatch({...row,...patch},record,data,false),null);
});
test('ripresa parziale rifiutata se incerta o scaduta',()=>{
  const r={...row,status:'PARZIALE'},d={row:Object.values(r),choice:'RIPRENDI'};
  const now=Date.parse('2027-01-23T08:30:00Z'),st={fingerprint:record.fingerprint};
  assert.deepEqual(reviewPatch(r,st,d,false,now),{status:'DA INVIARE'});
  assert.equal(reviewPatch(r,record,d,false,now),null);
  assert.equal(reviewPatch(r,st,d,false,now+180*60000),null);
});
test('PWA ammette la didascalia vuota solo con allegato',()=>{
  const m={...row,text:''}, now=Date.parse('2027-01-22T08:30:00Z');
  assert.ok(validate(m,now));assert.ok(!validate({...m,attachment:{name:'prova.jpg'}},now));
});

test('avviso allegato anche con data italiana e didascalia diversa',()=>{
  const existing=[['23/01/2027 09:00','Demo','Altro','','','file-123']];
  assert.ok(duplicate(existing,{...row,compareFiles:true}));
  assert.ok(!duplicate(existing,{...row,to:'Altri',compareFiles:true}));
});

test('il controllo allegati distingue prova e reale anche con testo diverso',()=>{
  const existing=[['23/01/2027 09:00','Demo','Altro','','','file-00000000-0000-4000-8000-000000000001-sim']];
  assert.ok(!duplicate(existing,{...row,simulation:false,compareFiles:true}));
  assert.ok(duplicate(existing,{...row,simulation:true,compareFiles:true}));
});
