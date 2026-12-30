import test from 'node:test';
import assert from 'node:assert/strict';
import { saveList } from '../save-list.mjs';

test('due salvataggi concorrenti conservano entrambe le liste', async () => {
  let record = null, revision = 0, conflicts = 0;
  const store = {
    async getWithMetadata() { return record; },
    async setJSON(_key, data, condition) {
      if (record ? condition.onlyIfMatch !== record.etag : !condition.onlyIfNew) {
        conflicts++;
        return {modified:false};
      }
      record = {data,etag:String(++revision)};
      return {modified:true};
    }
  };
  await Promise.all([saveList(store,'Prima',['1']),saveList(store,'Seconda',['2'])]);
  assert.equal(conflicts,1);
  assert.equal(await saveList(store,'prima',['3']),false);
  assert.deepEqual(record.data,{Prima:['1'],Seconda:['2']});
});
