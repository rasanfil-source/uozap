import { api, accountId, panelId, envValues, setEnv } from './netlify-admin.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
const file = new URL('./engine.json', import.meta.url);
let engine;
try { engine = JSON.parse(await readFile(file,'utf8')); } catch(e) { if(e.code!=='ENOENT') throw e; }
const account = await api.getAccount({account_id:accountId});
if(account.type_name!=='Free' || account.auto_topup_enabled) throw new Error('Piano gratuito non confermato');
// The legacy setup can only import readable values. Fail before any creation or write.
const required=['GOOGLE_SERVICE_ACCOUNT_JSON','SHEET_ID','RITMO_SESSION_KEY'];
const values=await envValues(panelId);
for(const key of required)if(!values[key])throw Error('Valore assente o non leggibile. Configurare il motore senza copiare segreti dal pannello. Variabile '+key);
const panelKeys=await api.getEnvVars({account_id:accountId,site_id:panelId,context_name:'production'});
for(const key of ['RITMO_OWNER_EMAIL','RITMO_PANEL_ORIGIN']){
  if(!panelKeys.some(entry=>entry.key===key))throw Error('Configura prima sul pannello in produzione la variabile '+key);
}
if(panelKeys.some(entry=>entry.key==='RITMO_MACHINE_KEY'))throw Error('Pannello già configurato. Preparazione interrotta per preservare le chiavi.');
if(!engine) {
  const {RITMO_TEAM_SLUG:account_slug,RITMO_ENGINE_NAME:name}=process.env;
  if(!account_slug || !name)throw Error('Imposta RITMO_TEAM_SLUG e RITMO_ENGINE_NAME per il primo avvio.');
  const site=await api.createSiteInTeam({account_slug,body:{name,sso_login:false}});
  engine={id:site.id,url:site.ssl_url || `https://${site.name}.netlify.app`};
  await writeFile(file,JSON.stringify(engine,null,2)+'\n');
}
if(!engine.id || engine.id===panelId)throw Error('Motore non valido');
const keys=await api.getEnvVars({account_id:accountId,site_id:engine.id,context_name:'production'});
if(keys.some(entry=>entry.key==='RITMO_MACHINE_KEY'))throw Error('Motore già configurato. Preparazione interrotta per preservare le chiavi.');
for(const key of required) {
  await setEnv(engine.id,key,values[key]);
}
const machineKey=randomBytes(32).toString('hex');
await setEnv(engine.id,'RITMO_MACHINE_KEY',machineKey);
await setEnv(panelId,'RITMO_MACHINE_KEY',machineKey);
await setEnv(panelId,'RITMO_ENGINE_URL',engine.url,false);
await setEnv(engine.id,'AWS_LAMBDA_JS_RUNTIME','nodejs22.x',false);
console.log(JSON.stringify({engine,plan:account.type_name,autoTopup:account.auto_topup_enabled,secretsConfigured:true}));
