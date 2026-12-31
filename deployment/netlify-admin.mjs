// Local operations only. Never deploy this file or print tokens/environment values.
import {readFileSync} from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
if (!process.env.NETLIFY_CLI_ROOT) throw new Error('Imposta NETLIFY_CLI_ROOT sulla cartella del pacchetto netlify-cli installato.');
export const cliRoot = resolve(process.env.NETLIFY_CLI_ROOT);
const require = createRequire(join(cliRoot, 'package.json'));
const { readStoredAPIToken } = await import(pathToFileURL(require.resolve('@netlify/dev-utils')));
const { NetlifyAPI } = await import(pathToFileURL(require.resolve('@netlify/api')));
const stored = await readStoredAPIToken();
if (!stored.token) throw new Error('Accesso CLI Netlify mancante');
export const token = stored.token;
export const api = new NetlifyAPI(token);
export const {panelId}=JSON.parse(readFileSync(new URL('./netlify-probe/targets.json',import.meta.url),'utf8'));
export const accountId = '6b05b4f04aead4aafff92daf';
export async function envValues(siteId) {
  const entries = await api.getEnvVars({ account_id: accountId, site_id: siteId, context_name: 'production' });
  return Object.fromEntries(entries.filter(e=>!e.is_secret).map(e => [e.key, e.values.find(v => v.context === 'production')?.value ?? e.values.find(v => v.context === 'all')?.value]));
}
export async function setEnv(siteId, key, value, secret = true) {
  const params = { account_id: accountId, site_id: siteId, key };
  const entries = await api.getEnvVars(params);
  if(entries.some(e=>e.key===key)) {
    await api.setEnvVarValue({...params,body:{context:'production',value}});
  } else {
    const scopes=['functions','builds','runtime',...(!secret?['post_processing']:[])];
    await api.createEnvVars({...params,body:[{key,scopes,is_secret:secret,values:[{context:'production',value}]}]});
  }
}
if (process.argv[2] === 'inspect') {
  const account = await api.getAccount({account_id:accountId});
  console.log(JSON.stringify({type:account.type_name,credits:account.plan_credits,autoTopup:account.auto_topup_enabled},null,2));
  const sites = await api.listSites({filter:'all'});
  console.log(JSON.stringify(sites.filter(s=>s.account_id===accountId).map(s=>({id:s.id,name:s.name,private:s.sso_login,disabled:s.disabled})),null,2));
}
