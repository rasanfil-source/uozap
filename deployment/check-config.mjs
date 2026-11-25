import {api,accountId,panelId} from './netlify-admin.mjs';
import {readFile} from 'node:fs/promises';
const engine=JSON.parse(await readFile(new URL('./engine.json',import.meta.url),'utf8'));
for(const site of [panelId,engine.id]){
 const values=await api.getEnvVars({account_id:accountId,site_id:site,context_name:'production'});
 console.log(JSON.stringify({site,variables:values.map(v=>({key:v.key,secret:v.is_secret,scopes:v.scopes,values:v.values.map(x=>({context:x.context,length:x.value?.length,keys:Object.keys(x)}))}))},null,2));
}
