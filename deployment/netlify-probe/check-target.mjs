import {readFileSync, readdirSync} from 'node:fs';
import {strict as assert} from 'node:assert';
const root = new URL('./',import.meta.url);
const read = p => readFileSync(new URL(p,root),'utf8');
const [target,id] = process.argv.slice(2);
assert.ok(['Panel','Engine'].includes(target));
const panel = target==='Panel';
assert.match(id || '',/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i,'ID sito non valido');
assert.equal(id.toLowerCase()==='0046ce11-e178-4ec1-9e7e-27b66da28b72',panel,'Destinazione incoerente');
const dir = panel?'public':'engine-public';
const fn = panel?'panel-functions':'engine-functions';
const config=read('netlify.toml');
if(!panel) assert.equal(config,read('netlify.engine.toml'));
assert.ok(config.startsWith('[build]'));
assert.deepEqual(config.split(/\r?\n/).map(x=>x.trim()).filter(x=>/^(publish|functions)\s*=/.test(x)),[
  'publish = "'+dir+'"','functions = "'+fn+'"'
]);
const html=read(dir+'/index.html');
assert.equal(html.includes('Servizio riservato.'),!panel);
if(panel){
  for(const file of ['ritmo.css','ritmo.js']){
    assert.ok(html.includes('"/'+file+'"') && read(dir+'/'+file).length);
  }
  assert.deepEqual(readdirSync(new URL(fn,root)).sort(),['deploy-succeeded-background.mjs','ritmo-api.mjs']);
  for(const file of readdirSync(new URL(fn,root)))assert.doesNotMatch(read(fn+'/'+file),/\bschedule\s*:/);
}else assert.match(read(fn+'/clock.mjs'),/schedule:/);
