import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { combinedInbox } from '../src/notifications/inbox.js';
import { observeDelivery } from '../src/notifications/observer.js';

test('combined inbox gives primary source precedence before limiting results', async () => {
  const current = { id: 'one', message: 'stored', createdAt: 200 };
  const primary = { latest: async () => [current] };
  const legacy = {
    latest: async () => [
      { ...current, message: 'legacy' },
      ...Array.from({ length: 100 }, (_, n) => ({
        id: String(n),
        createdAt: n,
      })),
    ],
  };
  const page = await combinedInbox(primary, legacy).latest('demo');
  assert.equal(page.length, 100);
  assert.deepEqual(page[0], current);
  assert.equal(page.at(-1).createdAt, 1);
});
test('worker observer logs identifiers without message contents', () => {
  const events = [];
  const record = (fields, message) => events.push([fields, message]);
  const worker = new EventEmitter();
  observeDelivery(worker, { info: record, error: record, warn: record });
  const job = { id: '1', data: { message: 'private' } };
  worker.emit('failed', job, new Error('private'));
  worker.emit('stalled', job.id);
  worker.emit('error', new Error('private'));
  worker.emit('completed', job);
  assert.deepEqual(
    events.map((e) => e[1]),
    [
      'Delivery attempt failed',
      'Worker lost job lock',
      'Worker error',
      'Delivered',
    ],
  );
  assert.equal(JSON.stringify(events).includes('private'), false);
});

import { dependencyProbe } from '../src/health.js';
test('concurrent probes share work and retry after failure', async () => {
  let calls = 0;
  const probe = dependencyProbe(
    { $queryRawUnsafe: async () => 1 },
    {
      ping: async () => {
        if (++calls === 1) throw new Error('offline');
      },
    },
  );
  const first = probe();
  assert.equal(first, probe());
  await assert.rejects(first, /offline/);
  await Promise.all([probe(), probe()]);
  await probe();
  assert.equal(calls, 3);
});
test('delivery logs correlate retries and measure latency', () => {
  const worker = new EventEmitter();
  const events = [];
  const record = (fields) => events.push(fields);
  observeDelivery(worker, { debug: record, info: record });
  const job = {
    id: '2',
    data: { requestId: 'req', message: 'private' },
    timestamp: 1,
    processedOn: 21,
    finishedOn: 31,
    attemptsMade: 2,
    opts: { attempts: 4 },
  };
  worker.emit('active', job);
  worker.emit('completed', job, { inserted: false });
  assert.equal(events[0].requestId, 'req');
  assert.equal(events[1].durationMs, 10);
  assert.equal(events[1].ageMs, 30);
  assert.equal(events[1].inserted, false);
  assert.ok(!JSON.stringify(events).includes('private'));
});
