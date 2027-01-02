import {token,panelId} from './netlify-admin.mjs';
import {getStore} from './netlify-probe/node_modules/@netlify/blobs/dist/main.js';
import {readFile} from 'node:fs/promises';
const engine=JSON.parse(await readFile(new URL('./engine.json',import.meta.url),'utf8'));
const source=name=>getStore({name,siteID:panelId,token,consistency:'strong',region:'eu-central-1'});
const target=name=>getStore({name,siteID:engine.id,token,consistency:'strong',region:'eu-central-1'});
const marker='retired-to:'+engine.id;
const sessionName=process.env.RITMO_SESSION_STORE?.trim();
if(!sessionName?.endsWith('-session') || sessionName==='your-google-project-session')throw Error('Indicare il nome reale di RITMO_SESSION_STORE prima della migrazione.');
if(!engine.id || engine.id===panelId)throw Error('Destinazione migrazione non valida');
const cfg=await target('ritmo-control').get('settings',{type:'json'});
if(cfg && !cfg.paused) throw new Error('Sospendere il nuovo worker prima della migrazione');
const session=source(sessionName);
if(!await session.get('sessions/ritmo'))throw Error('Sessione di origine assente. Migrazione interrotta.');
const current=await session.get('locks/ritmo');
if(current!==marker){const claimed=await session.set('locks/ritmo',marker,{onlyIfNew:true});if(!claimed.modified)throw new Error('Sessione ancora in uso: migrazione rinviata');}
let count=0;
for(const name of [sessionName,'ritmo-message-journal','ritmo-pairing-notices','ritmo-attachments','ritmo-control']) {
  const from=source(name),to=target(name);
  for await(const page of from.list({paginate:true})) for(const blob of page.blobs){
    if(blob.key.startsWith('locks/'))continue;
    // Keep idempotency records, but never start a queue or copy an active lease.
    if(name==='ritmo-control' && blob.key!=='lists' && !blob.key.startsWith('drafts/'))continue;
    const binary=name==='ritmo-attachments';
    const options=binary?{type:'arrayBuffer'}:undefined;
    const record=await from.get(blob.key,options), existing=await to.get(blob.key,options);
    const matches=value=>value!==null && (binary?Buffer.from(value).equals(Buffer.from(record)):value===record);
    if(record===null)throw new Error('Origine cambiata durante la copia');
    if(existing!==null && !matches(existing))throw new Error('Destinazione contiene uno stato diverso: nessuna sovrascrittura');
    if(existing===null){const result=await to.set(blob.key,record,{onlyIfNew:true});if(!result.modified)throw new Error('Conflitto durante copia');}
    if(!matches(await to.get(blob.key,options)))throw new Error('Verifica copia fallita');count++;
  }
}
await target('ritmo-control').setJSON('settings',{paused:true,dryRun:true});
console.log(JSON.stringify({encryptedRecordsCopied:count,oldWorkerLocked:true,newWorkerPaused:true}));
