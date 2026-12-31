import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,cpSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
test('la build conserva la PWA Scrivi/Messaggi e rileva le risorse mancanti',()=>{
  const root=new URL('../',import.meta.url);
  const dir=mkdtempSync(join(tmpdir(),'ritmo-mobile-'));
  try{
    assert.match(readFileSync(new URL('netlify.toml',root),'utf8'),/node mobile-entry\.mjs/);
    for(const f of ['mobile-entry.mjs','public'])cpSync(new URL(f,root),join(dir,f),{recursive:true});
    const read=p=>readFileSync(join(dir,'public',p),'utf8');
    const build=()=>spawnSync(process.execPath,['mobile-entry.mjs'],{cwd:dir}).status;
    const html=read('app/index.html');
    assert.equal(build(),0);
    assert.equal(read('app/index.html'),html);
    assert.match(html,/id="write"/);
    assert.match(html,/id="agenda"/);
    assert.match(html,/id="composer"/);
    assert.match(html,/href="\/"[^>]*>Pannello di controllo/);
    assert.doesNotMatch(html,/class="metrics"/);
    assert.doesNotMatch(read('index.html'),/id="agenda"/);
    const manifest=JSON.parse(read('app/manifest.webmanifest'));
    assert.equal(manifest.start_url,'/app/');
    assert.equal(manifest.scope,'/app/');
    for(const path of ['app.js','api.js','model.js','sw.js','app.css','scheduler-utils.js'])
      assert.ok(existsSync(join(dir,'public/app',path)),path);
    rmSync(join(dir,'public/app/app.js'));
    assert.notEqual(build(),0);
  }finally{rmSync(dir,{recursive:true,force:true})}
});

import {quietQueue,serviceStatus,messages,duplicate,listDuplicate} from '../public/app/model.js';
import {safetyMinutes} from '../timing.mjs';
import * as mobile from '../public/app/scheduler-utils.js';
import * as worker from '../../../wa-scheduler/src/util.js';

test('la sveglia in attesa non genera il falso allarme del vecchio timer al minuto',()=>{
  const now=Date.now();
  const data={settings:{paused:false,dryRun:false},alarm:{configured:true,safetyMinutes},
    clock:{at:now-20*60000},economy:{}};
  assert.equal(serviceStatus(data,[],now).kind,'ready');
  assert.equal(serviceStatus(data,[],now+60*60000).kind,'error');
  data.alarm.configured=false;
  const missing=serviceStatus(data,[],now);
  assert.equal(missing.kind,'error');
  assert.match(missing.notice,/Sveglia non configurata.*30 minuti/);
  assert.doesNotMatch(missing.notice,/Timer non aggiornato/);
  data.alarm.safetyMinutes=1;
  assert.match(serviceStatus(data,[],now).notice,/Timer non aggiornato/);
});

test('la PWA e il motore validano gli stessi numeri e gli stessi orari',()=>{
  const source=readFileSync(new URL('../../../wa-scheduler/src/util.js',import.meta.url),'utf8').replaceAll('\r','');
  const copy=readFileSync(new URL('../public/app/scheduler-utils.js',import.meta.url),'utf8').replaceAll('\r','');
  assert.ok(source.includes(copy));
  for(const raw of ['+000000000','00393331234567','06 12345678','+39 333-1234567','+1'])
    assert.equal(worker.normalizePhone(raw),mobile.normalizePhone(raw));
  for(const raw of ['28/03/2027 02:30','31/10/2027 02:30','2027-01-15 17:45',46450.1,1e15])
    assert.equal(worker.parseSheetDate(raw,'Europe/Rome'),mobile.parseSheetDate(raw,'Europe/Rome'));
});

test('timer vecchio con sveglia futura e ultimo esito storico separato',()=>{
  const now=Date.now(), old=now-86400000;
  const data={settings:{paused:false,dryRun:false},clock:{at:old},economy:{next:now+3600000},
    health:{at:old,status:'error',message:'Guasto passato'}};
  assert.match(serviceStatus(data,[],now).notice,/Timer non aggiornato/);
  data.clock.at=now;
  assert.equal(serviceStatus(data,[],now).kind,'warn');
  assert.match(serviceStatus(data,[],now).notice,/Verifica WhatsApp/);
});
test('annullati riprogrammabili, esiti incerti e inviati ancora protetti',async()=>{
  const data={date:'2027-01-03 12:00',text:'test',to:'+393331234567'};
  const {revision}=await import('../sheet-lists.mjs');
  data.revision=revision([data.to]);
  for(const status of ['ANNULLATO','ELIMINATO','CANCELLATO','DA VERIFICARE','INVIATO','SOSPESO']){
    const rows=[[data.date,data.to,data.text,status]];
    const protectedRow=['DA VERIFICARE','INVIATO','SOSPESO'].includes(status);
    assert.equal(duplicate(rows,data),protectedRow);
    assert.equal(await listDuplicate(rows,data),protectedRow);
    if(status==='SOSPESO')assert.equal(messages(rows).history[0].issue,false);
  }
});

test('duplicati distinti per tipo, testo numerico e opzioni normalizzate',()=>{
  const data={date:'2027-01-03 12:00',text:'12345',to:'Mario'};
  const row=[data.date,data.to,12345];
  assert.ok(duplicate([row],data));
  const file=[data.date,data.to,'','','','file-abc'];
  assert.equal(duplicate([file],{...data,text:'',attachment:{},requestId:'xyz'}),false);
  assert.ok(duplicate([file],{...data,text:'',attachment:{},requestId:'abc'}));
  const poll=[data.date,data.to,'Test','','','poll-a','',JSON.stringify({name:'Test',values:['A','B']})];
  assert.ok(duplicate([poll],{...data,text:' Test ',poll:{values:['A',' B']}}));
  assert.equal(duplicate([poll],{...data,text:'Test',poll:{values:['C','D']}}),false);
  poll[7]=JSON.stringify({name:'Test',values:['a','A']});
  assert.equal(messages([poll]).upcoming[0].issue,true);
});

test('simulazione e reale sono distinti se la modalità è nota',async()=>{
  const {revision}=await import('../sheet-lists.mjs');
  const draft={date:'2027-01-03 12:00',to:'+393331234567',text:'test',simulation:false};
  draft.revision=revision([draft.to]);
  const row=[draft.date,draft.to,draft.text,'','','00000000-0000-4000-8000-000000000001-sim'];
  assert.equal(duplicate([row],draft),false);
  assert.equal(await listDuplicate([row],draft),false);
  assert.equal(duplicate([row],{...draft,simulation:true}),true);
  row[5]='legacy';
  assert.equal(duplicate([row],draft),true);
});

test('preparazione interrotta rimuove solo la propria cartella temporanea',()=>{
  const base=mkdtempSync(join(tmpdir(),'ritmo-stage-test-'));
  const root=join(base,'ritmo-stage-'+'1'.repeat(32)),file=join(base,'stage-release.mjs');
  try{
    cpSync(new URL('../stage-release.mjs',import.meta.url),file);
    assert.notEqual(spawnSync(process.execPath,[file,root]).status,0);
    assert.equal(existsSync(root),false);
    mkdirSync(root);
    assert.notEqual(spawnSync(process.execPath,[file,root]).status,0);
    assert.ok(existsSync(root));
  }finally{rmSync(base,{recursive:true,force:true})}
});

test('polling ridotto solo con coda vuota o lontana, senza anomalie',()=>{
  const now=Date.now(),later={at:now+3600000};
  assert.ok(quietQueue([],now));
  assert.ok(quietQueue([later],now));
  for(const item of [{at:now+300000},{at:now-1},{...later,status:'IN INVIO'},{...later,issue:true},{}])
    assert.equal(quietQueue([later,item],now),false);
});
