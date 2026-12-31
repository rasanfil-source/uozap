import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,cpSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const root=new URL('../',import.meta.url);
const panel='0046ce11-e178-4ec1-9e7e-27b66da28b72';
test('separa configurazioni e destinazioni',()=>{
  const cwd=mkdtempSync(join(tmpdir(),'ritmo-'));
  try{
    for(const f of ['check-target.mjs','targets.json','public','engine-public','panel-functions','engine-functions','netlify.toml','netlify.engine.toml'])cpSync(new URL(f,root),join(cwd,f),{recursive:true});
    const ok=(target,id)=>spawnSync(process.execPath,['check-target.mjs',target,id],{cwd}).status===0;
    assert.ok(ok('Panel',panel));
    assert.ok(!ok('Panel','other'));
    cpSync(join(cwd,'netlify.engine.toml'),join(cwd,'netlify.toml'));
    assert.ok(!ok('Panel',panel));
    assert.ok(!ok('Engine',panel));
    assert.ok(!ok('Engine','other'));
    assert.ok(ok('Engine','01234567-89ab-cdef-0123-456789abcdef'));
    writeFileSync(join(cwd,'targets.json'),'{}');
    assert.ok(!ok('Engine','01234567-89ab-cdef-0123-456789abcdef'));
  }finally{rmSync(cwd,{recursive:true,force:true})}
});
