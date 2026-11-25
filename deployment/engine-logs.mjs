import {api,token,panelId} from './netlify-admin.mjs';
import {readFile} from 'node:fs/promises';
import {getStore} from './netlify-probe/node_modules/@netlify/blobs/dist/main.js';
import {buildFunctionLogsUrl,fetchHistoricalLogs} from 'file:///C:/Users/romolo/AppData/Local/npm-cache/_npx/da5c1b6ea715e8b4/node_modules/netlify-cli/dist/commands/logs/log-api.js';
const e=JSON.parse(await readFile(new URL('./engine.json',import.meta.url),'utf8'));
const control=getStore({name:'ritmo-control',siteID:e.id,token,consistency:'strong',region:'eu-central-1'});
console.log(JSON.stringify({wrappedKeyPresent:!!await control.get('session-key'),settings:await control.get('settings',{type:'json'}),clock:await control.get('clock',{type:'json'})}));
for(const [siteId,functionName] of [[panelId,'deploy-succeeded-background'],[e.id,'clock'],[e.id,'dispatch-background']]){
  const logs=await fetchHistoricalLogs({baseUrl:buildFunctionLogsUrl({siteId,functionName}),accessToken:token,from:Date.now()-30*60000,to:Date.now()});
  console.log(JSON.stringify({functionName,logs:logs.slice(-10)}));
}
