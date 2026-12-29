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
