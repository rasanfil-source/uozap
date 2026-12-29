import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,cpSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
test('la build conserva la PWA Scrivi/Messaggi e rileva le risorse mancanti',()=>{
  const root=new URL('../',import.meta.url);
  const dir=mkdtempSync(join(tmpdir(),'ritmo-mobile-'));
  try{
    assert.match(readFileSync(new URL('netlify.toml',root),'utf8'),/node mobile-entry\.mjs/);
    for(const f of ['mobile-entry.mjs','public'])cpSync(new URL(f,root),join(dir,f),{recursive:true});
    const read=p=>readFileSync(join(dir,'public',p),'utf8');
    const build=()=>spawnSync(process.execPath,['mobile-entry.mjs'],{cwd:dir}).status;
    const html=read('app/index.html');
    assert.equal(build(),0);
    assert.equal(read('app/index.html'),html);
    assert.match(html,/id="write"/);
    assert.match(html,/id="agenda"/);
    assert.match(html,/id="composer"/);
    assert.match(html,/href="\/"[^>]*>Pannello di controllo/);
    assert.doesNotMatch(html,/class="metrics"/);
    assert.doesNotMatch(read('index.html'),/id="agenda"/);
    const manifest=JSON.parse(read('app/manifest.webmanifest'));
    assert.equal(manifest.start_url,'/app/');
    assert.equal(manifest.scope,'/app/');
    for(const path of ['app.js','api.js','model.js','sw.js','app.css','scheduler-utils.js'])
      assert.ok(existsSync(join(dir,'public/app',path)),path);
    rmSync(join(dir,'public/app/app.js'));
    assert.notEqual(build(),0);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
