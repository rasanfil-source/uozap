import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const files=[];
for(const directory of ['src','test','web','scripts'])for(const name of fs.readdirSync(directory))if(/\.m?js$/.test(name))files.push(path.join(directory,name));
for(const file of files){const result=spawnSync(process.execPath,['--check',file],{stdio:'inherit'});if(result.status!==0)process.exit(1);}
if(spawnSync(process.execPath,['scripts/build-preview.mjs','--check'],{stdio:'inherit'}).status!==0)process.exit(1);
const html=fs.readFileSync('ritmo-demo.html','utf8');
const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
if(!scripts.length)throw Error('Anteprima autonoma incompleta');
for(const [,attrs,script] of scripts){
  if(/\bsrc\s*=/i.test(attrs) || !script.trim())throw Error('Script mancante o esterno nella demo');
  const mode=/type\s*=\s*['"]module['"]/i.test(attrs)?'module':'commonjs';
  const result=spawnSync(process.execPath,['--input-type='+mode,'--check'],{input:script,stdio:['pipe','inherit','inherit']});
  if(result.status!==0)process.exit(1);
}
const pkg=JSON.parse(fs.readFileSync('package.json')),lock=JSON.parse(fs.readFileSync('package-lock.json'));
for(const file of ['package-lock.json','../deployment/netlify-probe/package-lock.json']){
  if(!fs.existsSync(file))continue;
  const {packages}=JSON.parse(fs.readFileSync(file));
  for(const [name,entry] of Object.entries(packages)){
    if(!entry.resolved?.startsWith('https://registry.npmjs.org/') || !entry.resolved.endsWith('.tgz'))continue;
    if(!entry.resolved.endsWith('-'+entry.version+'.tgz'))throw Error(file+' versione incoerente: '+name);
  }
  if(file.startsWith('../') && packages['node_modules/@whiskeysockets/baileys'].version!==lock.packages['node_modules/@whiskeysockets/baileys'].version)
    throw Error('Versioni Baileys divergenti');
}
if(pkg.version!==lock.packages[''].version || pkg.version!==lock.version || pkg.engines.node!==lock.packages[''].engines.node)throw new Error('package e lockfile non allineati');
console.log(`Sintassi verificata: ${files.length} file. Versione e requisito Node allineati.`);

if(fs.existsSync('../deployment/netlify-probe/check-cloud.mjs'))
  await import('../../deployment/netlify-probe/check-cloud.mjs');
