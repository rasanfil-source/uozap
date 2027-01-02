import { sessionEnvelope } from './session-envelope.mjs';

export const MAX_FORM_BYTES = 5_650_000;
const MAX_FILE_BYTES = 4_000_000;
const allowed = new Set(['image/jpeg', 'image/png', 'application/pdf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);

export function validateAttachment(file) {
  if (!file || !allowed.has(file.type) || typeof file.name !== 'string'
    || !file.name.trim() || file.name.length > 180 || /[\\/\x00-\x1f]/.test(file.name)
    || typeof file.base64 !== 'string' || file.base64.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) {
    throw new Error('Allegato non valido');
  }
  const buffer = Buffer.from(file.base64, 'base64');
  if (!buffer.length || buffer.length > MAX_FILE_BYTES || buffer.toString('base64') !== file.base64) {
    throw new Error('Allegato non valido');
  }
  return { name: file.name, type: file.type, base64: file.base64 };
}

// Binary v2: a non-base64 marker followed by the authenticated envelope.
// A single encrypted payload binds metadata and original bytes to the row.
function pack(id,key,input){
  const {name,type,base64}=validateAttachment(input);
  const bytes=Buffer.concat([Buffer.from(JSON.stringify({name,type})+'\n'),Buffer.from(base64,'base64')]);
  const sealed=sessionEnvelope(key,'attachment:v2:'+id).seal(bytes);
  const raw=Buffer.concat([Buffer.from([0,2]),Buffer.from(sealed,'base64')]);
  return raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
}
function unpack(id,key,value){
  const raw=Buffer.from(value);
  if(raw[0]!==0)return validateAttachment(JSON.parse(sessionEnvelope(key,id).open(raw.toString('ascii')).toString()));
  if(raw[1]!==2)throw Error('Formato allegato sconosciuto');
  const bytes=sessionEnvelope(key,'attachment:v2:'+id).open(raw.subarray(2).toString('base64'));
  const boundary=bytes.indexOf(10);
  if(boundary<1)throw Error('Allegato non valido');
  return validateAttachment({...JSON.parse(bytes.subarray(0,boundary).toString()),base64:bytes.subarray(boundary+1).toString('base64')});
}

export function attachmentStore(blobs, key) {
  return {
    async save(id, file) {
      const encrypted = pack(id,key,file);
      if (!(await blobs.set(id, encrypted, { onlyIfNew: true })).modified) throw new Error('Allegato già presente');
      console.info('Ritmo archivio', {attachmentsAdded:1, encryptedBytes:Buffer.byteLength(encrypted)});
    },
    async ensure(id, file) {
      // A conditional write may have succeeded even if its response was lost.
      try { await this.save(id, file); }
      catch (error) {
        const saved = await this.load(id);
        if (saved.name !== file.name || saved.type !== file.type ||
            !saved.buffer.equals(Buffer.from(file.base64,'base64'))) throw error;
      }
    },
    async load(id) {
      const encrypted = await blobs.get(id,{type:'arrayBuffer'});
      if (!encrypted) throw new Error('Allegato mancante');
      const file = unpack(id,key,encrypted);
      return { name: file.name, type: file.type, buffer: Buffer.from(file.base64, 'base64') };
    },
  };
}
