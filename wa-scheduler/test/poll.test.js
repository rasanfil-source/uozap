import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePoll, parsePollCell } from '../src/poll.js';

test('poll richiede una domanda e due opzioni distinte e abilita la selezione multipla', () => {
  assert.deepEqual(normalizePoll({ name: 'Quale?', values: ['A', 'B'] }), {
    name: 'Quale?', values: ['A', 'B'], selectableCount: 2,
  });
  assert.throws(() => normalizePoll({ name: 'Quale?', values: ['A'] }), /due opzioni/);
  assert.throws(() => normalizePoll({ name: 'Quale?', values: ['A', 'a'] }), /diverse/);
  assert.throws(() => normalizePoll({ name: ' ', values: ['A', 'B'] }), /domanda/);
});

test('sondaggio memorizzato in H viene validato e riletto', () => {
  assert.deepEqual(parsePollCell('{"name":"Quale?","values":["A","B"],"selectableCount":2}'), {
    name: 'Quale?', values: ['A', 'B'], selectableCount: 2,
  });
  assert.equal(parsePollCell(''), null);
  assert.throws(() => parsePollCell('{bad'), /non validi/);
});
