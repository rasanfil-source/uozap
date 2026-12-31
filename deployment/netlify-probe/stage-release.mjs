// Build a disposable layout with the same relative paths as the source tree.
// No CLI, credentials, site links or deployment operations here.
import {cpSync, mkdirSync, readdirSync, rmSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const source=fileURLToPath(new URL('.',import.meta.url));
const root=resolve(process.argv[2] || '');
if(!/^ritmo-stage-[a-f0-9]{32}$/.test(root.split(/[\\/]/).at(-1)))throw Error('Percorso temporaneo non valido');
mkdirSync(root); // refuse to reuse an existing directory
try {
  const project=join(root,'deployment','netlify-probe'), worker=join(root,'wa-scheduler');
  for(const folder of [project,worker])mkdirSync(folder,{recursive:true});
  function copy(from,to,names){
    for(const name of names)cpSync(join(from,name),join(to,name),{recursive:true,dereference:true});
  }
  const common=['package.json','package-lock.json','node_modules'];
  copy(source,project,[...common,'targets.json','.nvmrc','public','engine-public','panel-functions','engine-functions',
    ...readdirSync(source).filter(name=>/\.(mjs|toml)$/.test(name))]);
  copy(resolve(source,'../../wa-scheduler'),worker,[...common,'src']);
} catch (error) {
  // mkdirSync above grants ownership of this directory only after success.
  rmSync(root,{recursive:true,force:true});
  throw error;
}
