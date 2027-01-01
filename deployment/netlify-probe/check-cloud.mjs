import {readdirSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('.',import.meta.url));
let checked=0;
for(const folder of ['','alarm-script','engine-functions','panel-functions','public','public/app','test']){
  for(const name of readdirSync(join(root,folder))){
    if(!/\.(?:m?js|gs)$/.test(name))continue;
    const path=join(root,folder,name);
    const gas=name.endsWith('.gs');
    const result=spawnSync(process.execPath,gas?['--check']:['--check',path],
      {input:gas?readFileSync(path):undefined,stdio:['pipe','inherit','inherit']});
    if(result.status!==0)throw Error('Verifica fallita: '+path);
    checked++;
  }
}
console.log('Sintassi cloud, PWA e GAS verificata su '+checked+' file.');
