import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { signedHeaders, verifyMachine } from '../machine-auth.mjs';
import { withNetlifySession } from '../netlify-session.mjs';
import { needsWork } from '../pending-work.mjs';
import { createBlobJournal } from '../blob-journal.mjs';
const key=randomBytes(32),secret=key.toString('hex');
const request=(body='{}',path='/.netlify/functions/control',headers=signedHeaders(secret,'POST',path,body))=>new Request('https://ritmo.test'+path,{method:'POST',headers,body});
test('firma: accetta richiesta autentica e rifiuta corpo/percorso/tempo alterati',()=>{
  const headers=signedHeaders(secret,'POST','/.netlify/functions/control','{}');
  assert.equal(verifyMachine(request(), '{}', secret),true);
  assert.equal(verifyMachine(request('{"action":"add"}',undefined,headers),'{"action":"add"}',secret),false);
  assert.equal(verifyMachine(request('{}','/other',headers),'{}',secret),false);
  assert.equal(verifyMachine(request('{}',undefined,headers),'{}',secret,Date.now()+91_000),false);
  assert.equal(verifyMachine(request('{}',undefined,{}),'{}',secret),false);
});
function memory(){const data=new Map();let rev=0;return {data,async set(id,value,o={}){if(o.onlyIfNew&&data.has(id)||o.onlyIfMatch&&data.get(id)?.etag!==o.onlyIfMatch)return {modified:false};data.set(id,{data:value,etag:String(++rev)});return {modified:true};},async get(id){return data.get(id)?.data??null;},async getWithMetadata(id){return data.get(id)??null;},async delete(id){data.delete(id);}};}
const options=blobs=>({blobs,key,sessionId:'ritmo',bufferJSON:{},leaseMs:1_200_000});
test('due worker simultanei: solo il proprietario usa la sessione',async()=>{
  const blobs=memory();let release;const wait=new Promise(r=>release=r);
  const first=withNetlifySession(options(blobs),async store=>{await store.assertOwner();await wait;});
  await new Promise(r=>setTimeout(r,5));
  await assert.rejects(withNetlifySession(options(blobs),()=>assert.fail()),{code:'SESSION_BUSY'});
  release();await first;assert.equal(await blobs.get('locks/ritmo'),null);
});
test('recupero dopo timeout rigido: sostituzione condizionale, nessuna concorrenza',async()=>{
  const blobs=memory();await blobs.set('locks/ritmo',JSON.stringify({owner:'terminated',expiresAt:Date.now()-1000}));
  await withNetlifySession(options(blobs),async store=>{await store.persist({creds:{registered:true}});assert.deepEqual(await store.restore(),{creds:{registered:true}});});
  assert.ok(!(await blobs.get('sessions/ritmo')).includes('registered'));
});
test('lock vecchi sconosciuti e durata non sicura non vengono rimossi',async()=>{
  const blobs=memory();await blobs.set('locks/ritmo','legacy-owner');
  await assert.rejects(withNetlifySession(options(blobs),()=>assert.fail()),{code:'SESSION_BUSY'});
  await assert.rejects(withNetlifySession({...options(memory()),leaseMs:1000},()=>assert.fail()),/Unsafe/);
});
test('proprietà persa: persistenza rifiutata senza sovrascrivere il successore',async()=>{
  const blobs=memory();await withNetlifySession(options(blobs),async store=>{
    await blobs.set('locks/ritmo','other');await assert.rejects(store.persist({secret:'x'}),/ownership/);
  });assert.equal(await blobs.get('locks/ritmo'),'other');
});
test('registro cifrato: simulazione e produzione restano separati',async()=>{
  const blobs=memory(),sim=createBlobJournal({blobs,key,dryRun:true}),live=createBlobJournal({blobs,key,dryRun:false});
  await sim.set('test',{sent:{Mario:'done'}});assert.equal(await live.get('test'),undefined);
  await live.set('test',{inflight:'Mario'});assert.equal((await live.get('test')).inflight,'Mario');
  assert.ok([...blobs.data.values()].every(x=>!x.data.includes('Mario')));
});
test('timer: niente lavoro per righe concluse/future; recupera invii interrotti e decisioni',()=>{
  const row=['25/11/2026 12:00','Mario','Test','','','id',''];const now=Date.parse('2026-11-25T11:00:00Z');
  assert.equal(needsWork([row],now),true);assert.equal(needsWork([row],now-60_000),false);
  for(const status of ['INVIATO','SIMULATO','ERRORE','DA VERIFICARE'])assert.equal(needsWork([[...row.slice(0,3),status,'','id','']],now),false);
  assert.equal(needsWork([[...row.slice(0,3),'IN INVIO','','id','']],now),true);
  assert.equal(needsWork([[...row.slice(0,3),'DA VERIFICARE','','id','RICEVUTO 1234abcd']],now),true);
  assert.equal(needsWork([['','','','','','','']],now),false);
});

test('nessun blocco permanente senza una durata valida, blocco malformato conservato',async()=>{
  const blobs=memory();
  for(const leaseMs of [undefined,NaN,'1200000',Infinity,Number.MAX_SAFE_INTEGER]){
    await assert.rejects(withNetlifySession({...options(blobs),leaseMs},()=>assert.fail()),/Unsafe/);
    assert.equal(await blobs.get('locks/ritmo'),null);
  }
  const old=JSON.stringify({expiresAt:'1'});
  await blobs.set('locks/ritmo',old);
  await assert.rejects(withNetlifySession(options(blobs),()=>assert.fail()),{code:'SESSION_BUSY'});
  assert.equal(await blobs.get('locks/ritmo'),old);
});
