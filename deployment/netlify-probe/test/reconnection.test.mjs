import test from 'node:test';
import assert from 'node:assert/strict';
import {Scheduler} from '../../../wa-scheduler/src/scheduler.js';
import {pairingHealth} from '../check-pairing.mjs';
test('la verifica del collegamento richiede una sessione aperta',()=>{
  const pending=pairingHealth('paired-reconnect-required');
  assert.equal(pending.status,'paired-reconnect-required');
  assert.equal(pending.connectedAt,undefined);
  assert.ok(pairingHealth('restored').connectedAt);
  assert.ok(pairingHealth('connected').connectedAt);
});
test('cloud offline prima della prenotazione: riga pendente, nuovo tentativo senza duplicati',async()=>{
 const row={row:2,id:'retry',date:'25/11/2026 08:13',to:'123@g.us',text:'test',status:'',note:''};
 let online=false,sends=0,claims=0;const records=new Map();
 const sheet={async readMessages(){return {rows:[{...row}]};},async setIds(){},async readRubrica(){return new Map();},async get(){return {...row};},async update(_id,patch){Object.assign(row,patch);if(patch.status==='IN INVIO')claims++;return true;}};
 const state={async get(id){return records.get(id);},async set(id,patch){records.set(id,{...records.get(id),...patch});}};
 const wa={isReady:()=>true,async prepare(){if(!online)throw new Error('offline');},async waitReady(){return true;},async sendText(){sends++;}};
 const cfg={timezone:'Europe/Rome',maxLateMs:7200000,dryRun:false,delayMinMs:3000,delayMaxMs:8000};
 const scheduler=()=>new Scheduler({sheet,state,wa,cfg,now:()=>Date.parse('2026-11-25T07:13:00Z'),log:{info(){},warn(){},error(){}}});
 await assert.rejects(scheduler().tick(),/offline/);assert.equal(row.status,'');assert.equal(claims,0);assert.equal(sends,0);
 online=true;await scheduler().tick();await scheduler().tick();assert.equal(row.status,'INVIATO');assert.equal(sends,1);assert.equal(claims,1);
});
