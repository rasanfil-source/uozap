import { api, accountId, panelId, envValues, setEnv } from './netlify-admin.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
const file = new URL('./engine.json', import.meta.url);
let engine;
try { engine = JSON.parse(await readFile(file,'utf8')); } catch(e) { if(e.code!=='ENOENT') throw e; }
const account = await api.getAccount({account_id:accountId});
if(account.type_name!=='Free' || account.auto_topup_enabled) throw new Error('Piano gratuito non confermato');
if(!engine) {
  const site=await api.createSiteInTeam({account_slug:'your-netlify-team',body:{name:'your-engine',sso_login:false}});
  engine={id:site.id,url:site.ssl_url || `https://${site.name}.netlify.app`};
  await writeFile(file,JSON.stringify(engine,null,2)+'\n');
}
const values=await envValues(panelId);
const existing=await envValues(engine.id);
for(const key of ['GOOGLE_SERVICE_ACCOUNT_JSON','SHEET_ID','RITMO_SESSION_KEY']) {
  if(!values[key]) throw new Error('Configurazione mancante: '+key);
  await setEnv(engine.id,key,values[key]);
}
const machineKey=existing.RITMO_MACHINE_KEY || randomBytes(32).toString('hex');
await setEnv(engine.id,'RITMO_MACHINE_KEY',machineKey);
await setEnv(panelId,'RITMO_MACHINE_KEY',machineKey);
await setEnv(panelId,'RITMO_ENGINE_URL',engine.url,false);
await setEnv(engine.id,'AWS_LAMBDA_JS_RUNTIME','nodejs22.x',false);
console.log(JSON.stringify({engine,plan:account.type_name,autoTopup:account.auto_topup_enabled,secretsConfigured:true}));
