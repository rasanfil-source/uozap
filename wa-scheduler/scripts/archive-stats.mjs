// Offline, read-only snapshot. Never print IDs, recipients or message data.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadConfig} from '../src/config.js';

const {dataDir}=loadConfig();
for(const file of ['state.json','state.dryrun.json']){
  let raw;
  try {raw=readFileSync(join(dataDir,file));}
  catch(error){
    if(error.code==='ENOENT'){console.log(JSON.stringify({file,missing:true}));continue}
    console.error(file,'non leggibile');process.exitCode=1;continue;
  }
  try {
    const data=JSON.parse(raw);
    if(!data || typeof data!=='object' || Array.isArray(data))throw Error();
    const rows=Object.values(data);
    let uncertain=0,resumable=0;
    for(const row of rows){
      if(!row || typeof row!=='object' || Array.isArray(row))throw Error();
      if(row.inflight || row.finalStatus==='DA VERIFICARE')uncertain++;
      else if(row.resumePending || row.reservation)resumable++;
    }
    console.log(JSON.stringify({file,bytes:raw.length,records:rows.length,uncertain,resumable}));
  } catch {console.error(file,'formato non riconosciuto');process.exitCode=1}
}
