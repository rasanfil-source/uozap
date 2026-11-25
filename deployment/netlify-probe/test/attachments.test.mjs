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
  assert.ok(!rows.get('file-test').includes(source.base64));
  rows.set('file-other', rows.get('file-test'));
  await assert.rejects(files.load('file-other'));
  await assert.rejects(files.save('file-test', source));
  assert.throws(() => validateAttachment({ ...source, base64: source.base64 + '!' }));
  assert.ok(needsWork([['25/11/2026 08:00', 'Me stesso', '', '', '', 'file-test']], Date.parse('2026-11-25T07:00:00Z')));
});
