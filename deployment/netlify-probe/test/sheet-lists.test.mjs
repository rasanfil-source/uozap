import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLists,legacy,revision,migrate} from '../sheet-lists.mjs';
import {saveList} from '../save-list.mjs';
const head=['Lista','Telefono','Nome','Attivo'];
const numbers=Array.from({length:257},(_,i)=>'+39000000'+String(i).padStart(3,'0'));
test('limite 256 per lista, deduplicazione e disattivazione',()=>{
 const rows=numbers.map(n=>['Cineforum',n,'','SI']);
 assert.throws(()=>parseLists([head,...rows]),/256/);
 assert.throws(()=>legacy({Cineforum:numbers}),/256/);
 rows[256][3]='NO';
 const lists=parseLists([head,...rows,['Cineforum',numbers[0]+' ','','Sì'],['Altra',numbers[0],'',true]]);
 assert.equal(lists.Cineforum.length,256);assert.equal(lists.Altra.length,1);
});
test('numeri non validi, ambiguità e formule bloccate',()=>{
 for(const bad of ['=123',393331234567,'333'])assert.throws(()=>parseLists([head,['Cineforum',bad,'','SI']]));
 assert.throws(()=>parseLists([head,['Cineforum',numbers[0],'','SI'],['cineforum',numbers[1],'','SI']]));
 assert.throws(()=>parseLists([head,['Cineforum',numbers[0]]]));
});
test('revisione stabile salvo cambio destinatari',()=>{
 assert.equal(revision(numbers),revision([...numbers].reverse()));
 assert.notEqual(revision(numbers),revision(numbers.slice(1)));
});
function fixture(){
 const orig={Cineforum:numbers.slice(0,2)};
 let record={data:orig,etag:'1'},grid,created=0;
 const db={getWithMetadata:async()=>record,setJSON:async(k,data,opt)=>{
  if(record.etag!==opt.onlyIfMatch)return {modified:false};
  record={data,etag:'2'};return {modified:true}
 }};
 const api={get:async()=>({data:{sheets:grid?[{properties:{sheetId:1,title:'Liste'}}]:[]}}),
 batchUpdate:async({requestBody})=>{created++;grid=requestBody.requests[2].updateCells.rows.map(r=>r.values.map(v=>v.userEnteredValue.stringValue))},
 values:{get:async()=>({data:{values:grid}})}};
 return {db,api,orig,created:()=>created,change:()=>grid=[head,['altra']],current:()=>record.data}
}
test('migrazione verificata, archivio integro, no seconda copia',async()=>{
 const f=fixture();assert.equal((await migrate(f.db,f.api,'demo')).count,2);
 assert.deepEqual(f.current()._archive,f.orig);assert.equal(await saveList(f.db,'extra',[]),false);
 await assert.rejects(migrate(f.db,f.api,'demo'));assert.equal(f.created(),1)
});
test('scheda esistente difforme, nessuna scrittura',async()=>{
 const f=fixture();f.change();await assert.rejects(migrate(f.db,f.api,'demo'),/coincide/);
 assert.equal(f.created(),0);assert.equal(f.current(),f.orig)
});
test('interruzione dopo creazione, ripartenza idempotente',async()=>{
 const f=fixture(),save=f.db.setJSON;f.db.setJSON=async()=>({modified:false});
 await assert.rejects(migrate(f.db,f.api,'demo'));assert.equal(f.current(),f.orig);
 f.db.setJSON=save;await migrate(f.db,f.api,'demo');assert.equal(f.created(),1)
});

test('un contatto errato esclude tutta e solo la sua lista',async()=>{
 const {availableLists}=await import('../sheet-lists.mjs');
 assert.deepEqual(availableLists([head,['A',numbers[0],'','SI'],['A','?','','SI'],['B',numbers[1],'','SI']]),{B:[numbers[1]]});
 assert.throws(()=>availableLists([['?']]));
});
