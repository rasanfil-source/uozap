import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { attachmentStore, validateAttachment } from '../attachments.mjs';
import { needsWork } from '../pending-work.mjs';

test('attachment-only rows become due and stored bytes are encrypted and bound to the row', async () => {
  const rows = new Map();
  const blobs = {
    async set(id, value) {
      if (rows.has(id)) return { modified: false };
      rows.set(id, value);
      return { modified: true };
    },
    async get(id) { return rows.get(id); },
  };
  const files = attachmentStore(blobs, randomBytes(32));
  const bytes = Buffer.from('%PDF-1.7');
  const source = { name: 'programma.pdf', type: 'application/pdf', base64: bytes.toString('base64') };
  await files.save('file-test', source);
  assert.deepEqual(await files.load('file-test'), { name: source.name, type: source.type, buffer: bytes });
  assert.ok(!Buffer.from(rows.get('file-test')).includes(bytes));
  rows.set('file-other', rows.get('file-test'));
  await assert.rejects(files.load('file-other'));
  await assert.rejects(files.save('file-test', source));
  assert.throws(() => validateAttachment({ ...source, base64: source.base64 + '!' }));
  assert.ok(needsWork([['25/11/2026 08:00', 'Me stesso', '', '', '', 'file-test']], Date.parse('2026-11-25T07:00:00Z')));
});

test('un allegato esistente deve corrispondere in contenuto, tipo e nome',async()=>{
  let sealed;
  const files=attachmentStore({
    async set(_,data){if(sealed)return {modified:false};sealed=data;return {modified:true}},
    async get(){return sealed}
  },randomBytes(32));
  const source={name:'a.pdf',type:'application/pdf',base64:'YWJj'};
  await files.ensure('a',source);
  await files.ensure('a',source);
  for(const delta of [{base64:'eHl6'},{type:'image/png'},{name:'b.pdf'}])
    await assert.rejects(files.ensure('a',{...source,...delta}));
  assert.equal((await files.load('a')).buffer.toString(),'abc');
});

test('conteggio archivio senza identificativi, una sola creazione su due richieste',async t=>{
  const logs=[];
  t.mock.method(console,'info',(...args)=>logs.push(args));
  let value;
  const files=attachmentStore({
    async set(_,data){if(value)return {modified:false};value=data;return {modified:true}},
    async get(){return value}
  },randomBytes(32));
  const source={name:'privato.pdf',type:'application/pdf',base64:'YWJj'};
  await files.ensure('identificativo',source);await files.ensure('identificativo',source);
  assert.deepEqual(logs,[['Ritmo archivio',{attachmentsAdded:1,encryptedBytes:Buffer.byteLength(value)}]]);
});

test('PWA completa e archivio binario fino a 4 MB, lettura del formato precedente',async()=>{
  const {validate}=await import('../public/app/model.js');
  const {sessionEnvelope}=await import('../session-envelope.mjs');
  const key=randomBytes(32),entries=new Map();
  const files=attachmentStore({async set(id,value){entries.set(id,value);return {modified:true}},async get(id){return entries.get(id)}},key);
  for(const n of [11264,13312,200000,3900000,4000000]){
    const bytes=Buffer.alloc(n,97),id='file-'+n;
    const attachment={name:'prova.pdf',type:'application/pdf',base64:bytes.toString('base64')};
    const payload={action:'add',date:'2027-01-23 09:00',to:'Demo',text:'',attachment};
    assert.equal(validate(payload,0),null);
    assert.ok(validate({...payload,text:'\u0001'.repeat(4000)},0));
    await files.save(id,attachment);
    assert.ok(entries.get(id) instanceof ArrayBuffer);
    assert.ok(entries.get(id).byteLength<n+256);
    assert.ok((await files.load(id)).buffer.equals(bytes));
    const legacy=sessionEnvelope(key,id).seal(Buffer.from(JSON.stringify(attachment)));
    entries.set(id,Uint8Array.from(Buffer.from(legacy)).buffer);
    assert.ok((await files.load(id)).buffer.equals(bytes));
  }
  assert.throws(()=>validateAttachment({name:'x.pdf',type:'application/pdf',base64:Buffer.alloc(4000001).toString('base64')}));
});
