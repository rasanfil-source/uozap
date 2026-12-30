import {api,accountId,panelId} from './netlify-admin.mjs';
import {readFile} from 'node:fs/promises';
const engine=JSON.parse(await readFile(new URL('./engine.json',import.meta.url),'utf8'));
const a=await api.getAccount({account_id:accountId});
console.log(JSON.stringify({site_access:a.site_access,site_sso_login:a.site_sso_login,site_sso_login_context:a.site_sso_login_context}));
// Only this new machine-authenticated project. Never change team-wide protection.
if(!engine.id || engine.id===panelId)throw Error('Destinazione non valida');
if(process.argv.includes('--apply'))await api.updateSite({site_id:engine.id,body:{sso_login:false,account_sso_login:false}});
for(const id of [engine.id,panelId]){const s=await api.getSite({site_id:id});console.log(JSON.stringify({site:s.name,sso:s.sso_login,inherited:s.account_sso_login}));}
const r=await fetch(engine.url+'/.netlify/functions/control');console.log(JSON.stringify({anonymousHttp:r.status}));
