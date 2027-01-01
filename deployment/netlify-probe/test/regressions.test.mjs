import { Scheduler } from '../../../wa-scheduler/src/scheduler.js';
import { GoogleSheet } from '../../../wa-scheduler/src/sheet.js';
import { schedule, execute, summary, diagnosis, reset } from '../economy.mjs';
import { maxLateMs } from '../timing.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPairing, pairDevice } from '../check-pairing.mjs';
import { EventEmitter } from 'node:events';
import { needsWork } from '../pending-work.mjs';

const when = Date.parse('2026-12-27T15:22:00Z');
async function run({ late = 0, mode, to = '123@g.us' } = {}) {
  let now = when + late,
    row = {
      row: 2,
      id: 'example',
      date: '27/12/2026 16:22',
      to,
      text: 'example',
      status: '',
      note: '',
    };
  const log = { info() {}, warn() {}, error() {} },
    records = new Map(),
    sends = [];
  const sheet = {
    async readMessages() {
      return { rows: [{ ...row }] };
    },
    async setIds() {},
    async readRubrica() {
      return new Map();
    },
    async get() {
      return { ...row };
    },
    async update(_id, patch) {
      Object.assign(row, patch);
      return true;
    },
  };
  const state = {
    async get(id) {
      return records.get(id);
    },
    async set(id, patch) {
      records.set(id, { ...records.get(id), ...patch });
    },
  };
  const wa = {
    isReady: () => true,
    async prepare() {
      if (mode === 'offline') throw Error('WhatsApp scollegato');
      if (mode === 'cancel') row.status = 'ANNULLATO';
    },
    async waitReady() {
      return mode !== 'drop';
    },
    async sendText() {
      sends.push(now - when);
    },
    async findGroups() {
      return [{ id: '123@g.us' }];
    },
  };
  const cfg = {
    timezone: 'Europe/Rome',
    maxLateMs,
    dryRun: false,
    delayMinMs: 3000,
    delayMaxMs: 3000,
    eligible: () => true,
  };
  const s = new Scheduler({
    sheet,
    state,
    wa,
    cfg,
    now: () => now,
    log,
    sleep: async (n) => {
      now += n;
    },
  });
  await s.tick();
  return { status: row.status, sends };
}
test('riga oltre scadenza con e senza connessione', async () => {
  const late = Date.parse('2026-12-29T18:13:00Z') - when;
  assert.equal((await run({ late, mode: 'offline' })).status, 'SCADUTO');
  assert.equal((await run({ late })).status, 'SCADUTO');
});
test('annullamento dopo lettura', async () => assert.equal((await run({ mode: 'cancel' })).sends.length, 0));
test('disconnessione prima di inviare', async () =>
  assert.equal((await run({ mode: 'drop' })).status, 'DA INVIARE'));
test('nome gruppo constructor', async () => {
  const r = await run({ to: 'constructor' });
  assert.equal(r.status, 'INVIATO');
  assert.equal(r.sends.length, 1);
});
test('limite superato nel ciclo destinatari', async () => {
  const r = await run({ to: '123@g.us;456@g.us', late: maxLateMs - 1000 });
  assert.deepEqual(r.sends, [maxLateMs - 1000]);
  assert.equal(r.status, 'SCADUTO');
});
test('due nomi uguali', async () => {
  const sheet = new GoogleSheet(
    { sheetId: 'x', tabs: { contacts: 'Rubrica' } },
    {},
    {
      credentialsJson: JSON.stringify({
        client_email: 'test@example.invalid',
        private_key: 'fake',
      }),
      sheetsOnly: true,
    },
  );
  sheet.api.spreadsheets.values.get = async () => ({
    data: {
      values: [
        ['ALFA', '1@g.us'],
        ['alfa ', '2@g.us'],
      ],
    },
  });
  const map = await sheet.readRubrica();
  assert.equal(map.size, 1);
  assert.equal([...map.values()][0], null);
});
test('simula budget per una sola riga per esecuzione', async (t) => {
  let record,
    ver = 0,
    now = when,
    old = Date.now,
    token;
  Date.now = () => now;
  t.after(() => (Date.now = old));
  const db = {
    getWithMetadata: async () => structuredClone(record),
    async setJSON(k, data, opt) {
      if (k === 'clock') return;
      if (opt.onlyIfNew ? !!record : opt.onlyIfMatch !== record.etag) return { modified: false };
      record = { data, etag: String(++ver) };
      return { modified: true };
    },
  };
  const cfg = { paused: false, dryRun: false },
    values = Array.from({ length: 6 }, (_, i) => ['27/12/2026 16:22', 'example', 'hello', '', '', 'id' + i]),
    visited = [];
  for (let i = 0; i < 6; i++) {
    token = null;
    await schedule(
      db,
      cfg,
      async () => values,
      async (id) => {
        token = id;
        return { status: 202 };
      },
    );
    if (token)
      await execute(db, token, cfg, async (eligible) => {
        const row = values.find((v) => v[3] === '' && eligible({ id: v[5] }));
        if (row) {
          visited.push(row[5]);
          row[3] = 'INVIATO';
          for (const v of values) if (!v[3]) eligible.defer({ id: v[5] });
          now += 12 * 60000;
        }
      });
    now += 1 * 60000;
  }
  assert.equal(visited.length, 6);
  assert.deepEqual(summary(record.data).isolated, []);
});
test('riattiva conserva i ritardi ancora attivi', async () => {
  let saved;
  const db = {
    getWithMetadata: async () => ({
      etag: 'e',
      data: {
        retries: {
          a: { row: 2, next: 0, count: 4 },
          b: { row: 3, next: Date.now() + 900000, count: 2 },
        },
      },
    }),
    setJSON: async (k, v) => {
      saved = v;
      return { modified: true };
    },
  };
  await reset(db);
  assert.equal(saved.retries.b.count, 2);
  assert.ok(!saved.retries.a);
});
test('GoogleSheet.update rispetta ANNULLATO anche se ID coincide', async () => {
  const sample = new GoogleSheet(
    { sheetId: 'x', tabs: { messages: 'Messaggi' } },
    {},
    {
      credentialsJson: JSON.stringify({
        client_email: 'test@example.invalid',
        private_key: 'fake',
      }),
      sheetsOnly: true,
    },
  );
  const row = ['27/12/2026 16:22', 'example', 'hello', 'ANNULLATO', '', 'example'];
  sample.messageSheetId = 12;
  sample.api = {};
  sample.api.spreadsheets = {
    batchUpdate: async () => ({
      data: {
        replies: [
          {
            createDeveloperMetadata: { developerMetadata: { metadataId: 12 } },
          },
        ],
      },
    }),
    values: {
      get: async () => ({ data: { values: [['example']] } }),
      batchGetByDataFilter: async () => ({
        data: { valueRanges: [{ valueRange: { values: [row] } }] },
      }),
      batchUpdateByDataFilter: async ({ requestBody }) => {
        row[3] = requestBody.data[0].values[0][3];
        return { data: { totalUpdatedRows: 1 } };
      },
    },
  };
  assert.equal(
    await sample.update(
      'example',
      { status: 'IN INVIO', note: 'demo' },
      { status: '', date: row[0], to: row[1], text: row[2] },
    ),
    false,
  );
  assert.equal(row[3], 'ANNULLATO');
});

test('gli errori di collegamento hanno motivi distinti e privi di dati personali', () => {
  const reasons = [
    'WhatsApp connection closed (401)',
    'No paired WhatsApp identity',
    'Unexpected WhatsApp pairing request',
    'WhatsApp connection timed out',
  ].map((msg) => diagnosis(Error(msg), 'SESSIONE'));
  assert.equal(new Set(reasons).size, 4);
  assert.ok(!reasons.includes('SESSIONE'));
});
function fixture(finish) {
  const ev = new EventEmitter(),
    writes = [];
  const old = { creds: { me: { id: 'old' } }, keys: { demo: { old: true } } };
  const store = {
    restore: async () => structuredClone(old),
    persist: async (v) => writes.push(structuredClone(v)),
  };
  const runtime = {
    DisconnectReason: { restartRequired: 515 },
    initAuthCreds: () => ({ registered: false }),
    makeWASocket({ auth }) {
      queueMicrotask(() => ev.emit('connection.update', { qr: 'demo' }));
      return { ev, end() {} };
    },
  };
  const options = {
    runtime,
    store,
    timeoutMs: 500,
    onQr(qr) {
      assert.equal(qr, 'demo');
      ev.emit('creds.update', { registered: true, me: { id: 'new' } });
      if (finish === 'open') ev.emit('connection.update', { connection: 'open' });
      else
        ev.emit('connection.update', {
          connection: 'close',
          lastDisconnect: { error: { output: { statusCode: finish } } },
        });
    },
  };
  return { options, writes };
}
test('Verifica non genera un QR né sovrascrive la sessione', async () => {
  const { options, writes } = fixture('open');
  await assert.rejects(checkPairing({ ...options, onQr: undefined }), /Unexpected WhatsApp pairing/);
  assert.equal(writes.length, 0);
});
test('QR esplicito dopo revoca, salvataggio solo dopo conferma', async () => {
  for (const result of ['open', 515]) {
    const { options, writes } = fixture(result);
    const status = await pairDevice(options);
    assert.equal(status.status, result === 'open' ? 'connected' : 'paired-reconnect-required');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].creds.me.id, 'new');
    assert.deepEqual(writes[0].keys, {});
  }
});
test('un abbinamento fallito conserva la sessione precedente', async () => {
  const { options, writes } = fixture(401);
  await assert.rejects(pairDevice(options), /401/);
  assert.equal(writes.length, 0);
});
test('lo stato di attesa resta elaborabile', () => {
  assert.equal(
    needsWork([['27/12/2026 16:22', 'example', 'hello', 'DA INVIARE', '', 'id']], when + 1000, false),
    true,
  );
});

test('QR e verifica usano la revisione Web corrente, senza richieste ripetute', async () => {
  const { options } = fixture('open');
  let calls = 0;
  const versions = [];
  const original = options.runtime.makeWASocket;
  options.runtime.fetchLatestWaWebVersion = async ({ signal }) => {
    calls++;
    assert.ok(signal instanceof AbortSignal);
    return { version: [2, 3000, 1060999999], isLatest: true };
  };
  options.runtime.makeWASocket = cfg => {
    versions.push(cfg.version);
    return original(cfg);
  };
  await pairDevice(options);
  await assert.rejects(checkPairing({ ...options, onQr: undefined }), /Unexpected WhatsApp pairing/);
  assert.equal(calls, 1);
  assert.deepEqual(versions, [[2, 3000, 1060999999], [2, 3000, 1060999999]]);
});
test('revisione Web non disponibile, obsoleta o non valida: fallback senza bloccare il QR', async () => {
  const { webVersion } = await import('../../../wa-scheduler/src/web-version.js');
  const results = [
    null, { version: [2, 3000, 1043857760], isLatest: false },
    { version: [2, 3000, 1043857760], isLatest: true },
    { version: [2, 3000, Infinity], isLatest: true },
    { version: [2, 3000, 1060999999], isLatest: true }
  ];
  const runtime = { async fetchLatestWaWebVersion() {
    const value = results.shift();
    if (!value) throw new Error('offline');
    return value;
  }};
  for (let i=0; i<4; i++) assert.deepEqual(await webVersion(runtime), [2, 3000, 1060740457]);
  assert.deepEqual(await webVersion(runtime), [2, 3000, 1060999999]);
});

test('PWA e worker concordano a mezzanotte e nei cambi di fuso',async()=>{
  const worker=await import('../../../wa-scheduler/src/util.js');
  const app=await import('../public/app/scheduler-utils.js');
  for(const zone of ['Europe/Rome','UTC','Europe/Rome']){
    const next=worker.parseSheetDate(46344,zone);
    assert.ok(next);
    assert.equal(app.parseSheetDate(46343.999999,zone),next);
    assert.equal(app.formatLocal(next,zone),worker.formatLocal(next,zone));
    assert.match(app.formatLocal(next,zone),/00:00:00$/);
  }
});
