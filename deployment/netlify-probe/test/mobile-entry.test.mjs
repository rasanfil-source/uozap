import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,cpSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
test('il deploy del pannello mantiene il collegamento installato /app/ e le risorse locali',()=>{
  const root=new URL('../',import.meta.url);
  const dir=mkdtempSync(join(tmpdir(),'ritmo-mobile-'));
  try{
    assert.match(readFileSync(new URL('netlify.toml',root),'utf8'),/node mobile-entry\.mjs/);
    for(const f of ['mobile-entry.mjs','public'])cpSync(new URL(f,root),join(dir,f),{recursive:true});
    const read=p=>readFileSync(join(dir,'public',p),'utf8');
    rmSync(join(dir,'public/app/index.html'),{force:true});
    execFileSync(process.execPath,['mobile-entry.mjs'],{cwd:dir});
    const html=read('app/index.html');
    assert.match(html,/id="compose"/);
    assert.match(html,/id="agenda"/);
    assert.match(html,/id="attivita"/);
    assert.match(html,/id="destinatari"/);
    assert.match(html,/id="impostazioni"/);
    assert.doesNotMatch(html,/class="metrics"/);
    assert.doesNotMatch(read('index.html'),/id="agenda"/);
    assert.match(html,/src="\/ritmo.js"/);
    const manifest=JSON.parse(read('app/manifest.webmanifest'));
    assert.equal(manifest.start_url,'/app/');
    assert.equal(manifest.scope,'/app/');
    const paths=[...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(m=>m[1]);
    for(const path of [...paths,...manifest.icons.map(icon=>icon.src),'/app/sw.js'])
      assert.ok(existsSync(join(dir,'public',path)),path);
  }finally{rmSync(dir,{recursive:true,force:true})}
});
