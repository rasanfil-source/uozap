import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleSheet } from '../src/sheet.js';

test('worker cloud: usa il segreto in memoria e limita lo scope a Fogli', async () => {
  const credentialsJson = JSON.stringify({ project_id: 'test-project', client_email: 'worker@example.test', private_key: 'fake' });
  const sheet = new GoogleSheet({ sheetId: 'test' }, {}, { credentialsJson, sheetsOnly: true });
  assert.equal(sheet.projectId, 'test-project');
  assert.deepEqual((await sheet.authClient.getClient()).scopes, ['https://www.googleapis.com/auth/spreadsheets']);
  assert.throws(() => new GoogleSheet({}, {}, { credentialsJson: 'malformed-secret' }), {
    message: 'Chiave Google non leggibile',
  });
});

function fixture() {
  const credentialsJson=JSON.stringify({project_id:'fake-project',client_email:'fake@example.test',private_key:'unused'});
  const sheet=new GoogleSheet({sheetId:'test',tabs:{messages:'Messaggi',contacts:'Rubrica',groups:'Gruppi'}},{info(){}},{credentialsJson});
  return sheet;
}
test('adattatore Google: rilettura comprende testo, destinatari, ID e azione',async()=>{
  const s=fixture();s.api={spreadsheets:{values:{get:async()=>({data:{values:[[],['17/11/2026 10:00','Mario','Testo','IN INVIO','token','abc','RICEVUTO 1234abcd']]}})}}};const row=await s.get('abc');assert.equal(row.text,'Testo');assert.equal(row.to,'Mario');assert.equal(row.action,'RICEVUTO 1234abcd');assert.equal(row.row,2);
});
test('adattatore Google: legge e valida il sondaggio in colonna H',async()=>{
  const s=fixture();s.api={spreadsheets:{values:{get:async()=>({data:{values:[[],['17/11/2026 10:00','Mario','Quale?','DA INVIARE','','id','',JSON.stringify({name:'Quale?',values:['A','B'],selectableCount:2})]]}})}}};const row=await s.get('id');assert.equal(row.poll.selectableCount,2);assert.equal(row.poll.values[1],'B');
});
test('adattatore Google: ID duplicati impediscono scritture per ID',async()=>{
  const s=fixture();let writes=0;s.api={spreadsheets:{values:{get:async()=>({data:{values:[['abc'],['abc']]}}),batchUpdate:async()=>writes++}}};await assert.rejects(s.update('abc',{status:'IN INVIO'}),/duplicato/);assert.equal(writes,0);
});
for (const move of ['before-bind','after-check']) {
  test('scrittura per ID con spostamento ' + move, async () => {
    const sheet=fixture();
    const rows = [['','','Testo','','','abc'],['','','Altro','','','xyz']];
    let bound, released=false;
    sheet.api={spreadsheets:{
      get:async()=>({data:{sheets:[{properties:{title:'Messaggi',sheetId:7}}]}}),
      batchUpdate:async ({requestBody:{requests:[request]}})=>{
        if (request.deleteDeveloperMetadata) { released=true; return {}; }
        if (move==='before-bind') rows.reverse();
        const range=request.createDeveloperMetadata.developerMetadata.location.dimensionRange;
        bound=rows[range.startIndex-1];
        return {data:{replies:[{createDeveloperMetadata:{developerMetadata:{metadataId:42}}}]}};
      },
      values:{
        get:async()=>({data:{values:rows.map(r=>[r[5]])}}),
        batchGetByDataFilter:async()=>({data:{valueRanges:[{valueRange:{values:[[...bound]]}}]}}),
        batchUpdateByDataFilter:async ({requestBody:{data:[write]}})=>{
          rows.reverse();
          assert.equal(write.dataFilter.developerMetadataLookup.metadataId,42);
          write.values[0].forEach((v,i)=>{if(v!==null) bound[i]=v;});
          return {data:{totalUpdatedRows:1}};
        }
      }
    }};
    assert.equal(await sheet.update('abc',{action:'RICEVUTO 1234abcd'}),move==='after-check');
    assert.equal(rows.find(r=>r[5]==='xyz')[6],undefined);
    assert.equal(rows.find(r=>r[5]==='abc')[6],move==='after-check'?'RICEVUTO 1234abcd':undefined);
    assert.equal(rows.find(r=>r[5]==='abc')[2],'Testo');
    assert.ok(released);
  });
}
test('adattatore Google: append senza retry automatico dopo errore di rete',async()=>{
  const s=fixture();let writes=0;s.api={spreadsheets:{values:{append:async()=>{writes++;throw Object.assign(new Error('timeout'),{code:'ETIMEDOUT'});}}}};await assert.rejects(s.appendMessage({id:'abc',date:'x',to:'y',text:'z'}),/timeout/);assert.equal(writes,1);
});
test('adattatore Google: sondaggio aggiunge H senza modificare l’append dei messaggi',async()=>{
  const s=fixture();const writes=[];s.api={spreadsheets:{values:{get:async()=>({data:{values:[['']]}}),update:async options=>writes.push(['header',options]),append:async options=>writes.push(['row',options])}}};await s.appendMessage({id:'poll-id',date:'x',to:'gruppo',text:'Quale?',poll:{name:'Quale?',values:['A','B']}});assert.equal(writes[0][1].range,'Messaggi!H1');assert.equal(writes[1][1].range,'Messaggi!A:H');assert.equal(JSON.parse(writes[1][1].requestBody.values[0][7]).selectableCount,2);
});
test('migrazione foglio: G occupata viene segnalata senza sovrascriverla',async()=>{
  const s=fixture();let writes=0;s.api={spreadsheets:{get:async()=>({data:{sheets:['Messaggi','Rubrica','Gruppi'].map(title=>({properties:{title}}))}}),values:{get:async()=>({data:{values:[['Dati personali']]}}),update:async()=>writes++}}};await assert.rejects(s.ensureTabs(),/colonna G è occupata/);assert.equal(writes,0);
});

test('il log di scrittura espone solo fase e codice, conserva la protezione contro righe spostate', async () => {
  const sheet = fixture(), logs=[];
  sheet.log.sheetWrite = (...args) => logs.push(args);
  sheet.messageSheetId=0;
  let released=false;
  sheet.api={spreadsheets:{
    batchUpdate:async ({requestBody:{requests:[request]}})=>{
      if(request.deleteDeveloperMetadata){released=true;return {};}
      return {data:{replies:[{createDeveloperMetadata:{developerMetadata:{metadataId:5}}}]}};
    },
    values:{
      get:async()=>({data:{values:[['demo']]}}),
      batchGetByDataFilter:async ({requestBody})=>{
        assert.equal(requestBody.majorDimension,'ROWS');
        return {data:{valueRanges:[{valueRange:{values:[['','','','','','demo']]}}]}};
      },
      batchUpdateByDataFilter:async ({requestBody})=>{
        assert.equal(requestBody.data[0].majorDimension,'ROWS');
        throw Object.assign(Error('informazione privata'),{response:{status:403}});
      }
    }
  }};
  await assert.rejects(sheet.update('demo',{status:'SCADUTO'}));
  assert.deepEqual(logs,[['SCRITTURA',403]]);
  assert.ok(released);
});

test('quote distinte su 60 secondi, attesa 429 e nessuna attesa a tentativi esauriti',async()=>{
  const sheet=fixture(), delays=[];
  let now=0;
  sheet.budget.now=()=>now;
  sheet.budget.wait=async ms=>{delays.push(ms);now+=ms};
  for(let i=0;i<48;i++){
    await sheet.budget.take('read');
    await sheet.budget.take('write');
  }
  assert.deepEqual(delays,[]);
  await sheet.budget.take('read');
  assert.deepEqual(delays,[60000]);
  let count=0;
  sheet.api={spreadsheets:{values:{get:async()=>{throw Object.assign(Error(),{code:++count===1?429:503})}}}};
  await assert.rejects(sheet.readMessages(),/Google/);
  assert.deepEqual(delays,[60000,60000,3000,6000]);
  assert.equal(count,4);
});
test('nome originale in dashboard e chiave normalizzata nel worker',async()=>{
  const s=fixture();
  s.api={spreadsheets:{values:{get:async()=>({data:{values:[['Mario Rossi','+393331234567']]}})}}};
  assert.ok((await s.readRubrica({display:true})).has('Mario Rossi'));
  assert.ok((await s.readRubrica()).has('mario rossi'));
});

test('simulazione personale indipendente dalla Rubrica e prefisso locale valido',async()=>{
  const {DryRunWhatsApp}=await import('../src/whatsapp.js');
  const {loadConfig}=await import('../src/config.js');
  const {Scheduler}=await import('../src/scheduler.js');
  assert.throws(()=>loadConfig({DEFAULT_COUNTRY_CODE:'abc'}),/DEFAULT_COUNTRY_CODE/);
  assert.equal(loadConfig({DEFAULT_COUNTRY_CODE:'+39'}).defaultCountryCode,'39');
  for(const alias of [false,true]){
    const log={info(){},warn(){}},wa=new DryRunWhatsApp({},log),journal={};
    const row={row:2,id:'',status:'',note:'',date:'30/12/2026 10:00',to:'Me stesso',text:'Fittizio'};
    const sheet={readMessages:async()=>({rows:[{...row}]}),readRubrica:async()=>new Map(alias?[['me stesso','+393331234567']]:[]),
      get:async()=>({...row}),update:async(id,v)=>{Object.assign(row,v);return true},setIds:async ([x])=>{row.id=x.id}};
    const state={get:()=>journal,set:(_,patch)=>{Object.assign(journal,patch)}};
    await new Scheduler({wa,state,sheet,cfg:{timezone:'Europe/Rome',dryRun:true,maxLateMs:60000},now:()=>Date.UTC(2026,11,30,9),log}).tick();
    assert.equal(journal.labels['Me stesso'],'prova-me@s.whatsapp.net');
    assert.equal(row.status,'SIMULATO');
  }
});

test('il riferimento al file sopravvive alla scrittura e alla lettura della riga', async () => {
  const sheet=fixture(), rows=[];
  sheet.api={spreadsheets:{values:{
    append:async req=>rows.push(req.requestBody.values[0]),
    get:async()=>({data:{values:[[],...rows]}})
  }}};
  for (const id of ['file-123','testo']) {
    await sheet.appendMessage({date:'30/12/2026 15:00',to:'Gruppo',text:'programma',id});
  }
  const saved=await sheet.readMessages();
  assert.deepEqual(saved.rows.map(r=>r.action),['ALLEGATO:file-123','']);
});

for(const n of [1,17,40])test('ID manuali con risultati invertiti, rilascio fallito e '+n+' righe',async()=>{
  const s=fixture(),stages=[];
  s.log={sheetWrite:stage=>stages.push(stage)};
  s.messageSheetId=1;
  let writes=0,wait=0,updated=0,changed=false;
  s.budget.now=()=>wait;s.budget.wait=async ms=>{wait+=ms};
  const items=Array.from({length:n},(_,i)=>({row:i+2,date:'x',to:'y',text:String(i),id:'id'+i}));
  s.api={spreadsheets:{
    async batchUpdate({requestBody:{requests}}){
      writes++;
      if(requests[0].deleteDeveloperMetadata)throw Error('cleanup');
      return {data:{replies:requests.map((_,i)=>({createDeveloperMetadata:{developerMetadata:{metadataId:i+1}}}))}};
    },
    values:{
      async batchGetByDataFilter({requestBody:{dataFilters}}){
        return {data:{valueRanges:dataFilters.map((f,i)=>({dataFilters:[f],valueRange:{values:[['x','y',changed?'edited':String(i)]]}})).reverse()}};
      },
      async batchUpdateByDataFilter({requestBody:{data}}){
        writes++;
        for(const entry of data)assert.equal(entry.values[0][5],'id'+(entry.dataFilter.developerMetadataLookup.metadataId-1));
        updated+=data.length;return {data:{totalUpdatedRows:data.length}};
      }
    }
  }};
  assert.equal(await s.setIds(items),true);
  assert.equal(updated,n);assert.equal(writes,3);assert.equal(wait,0);
  assert.deepEqual(stages,['RILASCIO']);
  changed=true;
  if(n===1)assert.equal(await s.setIds(items),false);
  else await assert.rejects(s.setIds(items),/cambiata/);
  assert.equal(updated,n);
});

test('verifica mirata legge gli ID e una riga, rileva modifiche, spostamenti e duplicati',async()=>{
  const sheet=fixture(), row=['data','dest','testo','IN INVIO','token','id'];
  let rows=[row,['data','altro','testo','','','other']],reads=0,full=0;
  sheet.api={spreadsheets:{values:{
    async batchGet(opts){
      reads++;assert.deepEqual(opts.ranges,['Messaggi!F2:F','Messaggi!A2:H2','Messaggi!H1']);
      return {data:{valueRanges:[{values:rows.map(r=>[r[5]])},{values:[rows[0]]},{}]}};
    },
    async get(){full++;return {data:{values:[[],...rows]}}}
  }}};
  assert.equal((await sheet.readClaim('id',2)).note,'token');
  row[3]='SOSPESO';
  assert.equal((await sheet.readClaim('id',2)).status,'SOSPESO');
  assert.equal(full,0);
  rows.reverse();
  assert.equal((await sheet.readClaim('id',2)).row,3);
  assert.equal(full,1);
  rows.push([...row]);
  await assert.rejects(sheet.readClaim('id',2),/duplicato/);
  assert.equal(reads,4);
});

test('modifiche alla colonna H invalidano la scrittura in entrambe le direzioni',async()=>{
  const sheet=fixture(), valid=JSON.stringify({name:'Test',values:['A','B']});
  sheet.messageSheetId=1;
  let row=['x','y','Test','','','abc','',valid],writes=0;
  sheet.api={spreadsheets:{
    batchUpdate:async()=>({data:{replies:[{createDeveloperMetadata:{developerMetadata:{metadataId:1}}}]}}),
    values:{
      get:async({range})=>({data:{values:range.endsWith('F2:F')?[['abc']]:[[],row]}}),
      batchGetByDataFilter:async()=>({data:{valueRanges:[{valueRange:{values:[row]}}]}}),
      batchUpdateByDataFilter:async()=>{writes++;return {data:{totalUpdatedRows:1}}}
    }
  }};
  for(const cell of ['{','[',valid,'',valid,JSON.stringify({name:'Test',values:['A','C']}),valid]){
    const expected=await sheet.get('abc');
    row[7]=cell;
    assert.equal(await sheet.update('abc',{note:'vecchio'},expected),false);
  }
  assert.equal(writes,0);
});

test('pulizia limitata ai riferimenti Ritmo datati e scaduti del progetto',async()=>{
  const sheet=fixture(),removed=[];
  const old={metadataKey:'ritmo-write',metadataValue:'v1:'+(Date.now()-90000000),visibility:'PROJECT'};
  const metadata=[old,{...old,metadataValue:'v1:'+Date.now()},{...old,metadataKey:'other'},
    {...old,metadataValue:undefined},{...old,visibility:'DOCUMENT'}].map((m,i)=>({...m,metadataId:i+1}));
  sheet.api={spreadsheets:{
    get:async()=>({data:{sheets:[{properties:{title:'Messaggi',sheetId:1},developerMetadata:metadata}]}}),
    batchUpdate:async({requestBody:{requests}})=>{
      for(const entry of requests)if(entry.deleteDeveloperMetadata)removed.push(entry.deleteDeveloperMetadata.dataFilter.developerMetadataLookup.metadataId);
      return {data:{replies:[{createDeveloperMetadata:{developerMetadata:{metadataId:9}}}]}};
    },
    values:{batchGetByDataFilter:async()=>({data:{valueRanges:[]}})}
  }};
  assert.equal(await sheet.setIds([{row:2,id:'abc'}]),false);
  assert.deepEqual(removed,[1,9]);
});

test('H come Note o Appunti conserva il dato originale, senza convertire un sondaggio in testo',async()=>{
  const sheet=fixture();
  const row=['x','Mario','Ciao','','','abc','','Appunto personale'];
  let header=' Note ';
  sheet.api={spreadsheets:{values:{
    get:async({range})=>{assert.equal(range,'Messaggi!A1:H');return {data:{values:[[...Array(7),header],row]}}},
    batchGet:async()=>({data:{valueRanges:[{values:[['abc']]},{values:[row]},{values:[[header]]}]}})
  }}};
  const get=async()=>(await sheet.readMessages()).rows[0];
  const r=await get();
  assert.equal(r.row,2);assert.equal(r.poll,null);assert.equal(r.pollError,'');
  assert.equal(r.pollCell,row[7]);
  header='APPUNTI';
  assert.equal((await sheet.readClaim('abc',2)).pollError,'');
  header='Sondaggio JSON';
  assert.ok((await sheet.readClaim('abc',2)).pollError);
  for(header of ['', 'Sondaggio JSON', 'Altro'])assert.ok((await get()).pollError);
  header='Note';
  row[5]='poll-abc';assert.ok((await get()).pollError);
  row[5]='abc';
  for(row[7] of ['{"name":','[1]','{"name":"Ciao","values":["A","B"]}'])assert.ok((await get()).pollError);
  header='Sondaggio JSON';assert.equal((await get()).poll.name,'Ciao');
});

test('Gruppi invariati senza scritture, sostituzione unica anche con elenco ridotto o vuoto',async()=>{
  const s=fixture(),writes=[];
  let before=[['A','1','ieri'],['B','2','ieri']];
  s.api={spreadsheets:{values:{
    async get(){return {data:{values:before}}},
    async update({requestBody,range}){
      assert.equal(range,'Gruppi!A2:C');
      writes.push(requestBody.values);before=requestBody.values.filter(v=>v[0]);
    }
  }}};
  assert.equal(await s.writeGroups([{id:'2',subject:'B'},{id:'1',subject:'A'}],'oggi'),false);
  assert.equal(writes.length,0);
  await s.writeGroups([{id:'2',subject:'B'}],'oggi');
  assert.deepEqual(writes,[[['B','2','oggi'],['','','']]]);
  await s.writeGroups([],'oggi');
  assert.deepEqual(writes[1],[['','','']]);
  assert.equal(await s.writeGroups([],'oggi'),false);
  assert.equal(writes.length,2);
});

test('la creazione di un sondaggio non sovrascrive una colonna H già usata',async()=>{
  for(const values of [[['Appunti'],['privato']],[[0]],[[false]],[[],['nota']]]){
    const sheet=fixture(),writes=[];
    sheet.api={spreadsheets:{values:{get:async()=>({data:{values}}),update:async v=>writes.push(v),append:async v=>writes.push(v)}}};
    await assert.rejects(sheet.appendMessage({date:'x',to:'y',id:'poll-test',poll:{name:'Scelta',values:['A','B']}}),/colonna H/);
    assert.deepEqual(writes,[]);
  }
});

test('la scheda Gruppi resta leggibile se la sostituzione viene rifiutata',async()=>{
  const sheet=fixture();
  let cleared=false;
  sheet.api={spreadsheets:{values:{
    async get(){return {data:{values:[['Vecchio','1','ieri']]}}},
    async clear(){cleared=true},
    async update(){throw Object.assign(Error('rifiutato'),{code:403})}
  }}};
  await assert.rejects(sheet.writeGroups([{id:'2',subject:'Nuovo'}],'oggi'),/rifiutato/);
  assert.equal(cleared,false);
});

test('pannello sincrono non attende un minuto per quota remota o locale',async()=>{
  const sheet=new GoogleSheet({interactive:true,sheetId:'test',tabs:{messages:'Messaggi'}},{},{credentialsJson:'{}'});
  let calls=0;
  sheet.budget.wait=()=>assert.fail('attesa nella richiesta sincrona');
  sheet.api.spreadsheets.values.get=async()=>{calls++;throw Object.assign(Error('quota'),{response:{status:429}})};
  await assert.rejects(sheet.get('id'),{httpStatus:429});
  sheet.budget.calls.read=Array(48).fill(Date.now());
  await assert.rejects(sheet.get('id'),{httpStatus:429});
  assert.equal(calls,1);
});

test('cloud: intestazioni su Messaggi vuoto, rispetto dei titoli e protezione prima riga',async()=>{
  const s=fixture();s.cfg.guardHeader=true;
  const calls=[];let header=[];
  s.api={spreadsheets:{
    get:async()=>({data:{sheets:[{properties:{title:'Messaggi',sheetId:0}}]}}),
    batchUpdate:async x=>{calls.push(x.requestBody.requests);header=['Quando','Chi'];},
    values:{get:async()=>({data:{values:[header]}}),append:async x=>calls.push(x.range)}
  }};
  const msg={date:'17/11/2026 09:00',to:'A',text:'Test',id:'abc'};
  await s.appendMessage(msg);
  await s.appendMessage({...msg,id:'def'});
  assert.equal(calls.length,3);
  assert.equal(calls[0][0].insertDimension.range.startIndex,0);
  assert.equal(calls[0][1].updateCells.rows[0].values.length,7);
  assert.deepEqual(calls.slice(1),['Messaggi!A2:G','Messaggi!A2:G']);
  header=[46343,'Mario','Vecchio'];
  await assert.rejects(s.appendMessage(msg),{code:'HEADER_CONFLICT'});
  assert.equal(calls.length,3);
});
