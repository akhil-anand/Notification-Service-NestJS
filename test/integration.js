import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Queue } from 'bullmq';
import request from 'supertest';
import { config } from '../src/config.js';
import { database, deliver } from '../src/repository.js';
import { startWorker } from '../src/worker.js';
import { startApi } from '../src/main.js';

test('HTTP to Redis to PostgreSQL, including concurrent redelivery', async () => {
  const key = randomUUID();
  const options = {
    ...config({
      ...process.env,
      API_KEYS: JSON.stringify([{ key, role: 'admin' }]),
    }),
    level: 'silent',
    port: 0,
  };
  const db = database(options.url);
  const name = randomUUID();
  const recipient = randomUUID();
  const queue = new Queue(name, { connection: options.connection });
  const app = await startApi(options, name);
  const http = request(app.getHttpServer());
  let runtime;
  try {
    const {
      body: { id },
      headers,
    } = await http
      .post('/notifications')
      .set('X-API-Key', key)
      .send({ recipient, message: 'Delivery test' })
      .expect(202);
    const status = () =>
      http
        .get('/notifications/' + id)
        .set('X-API-Key', key)
        .expect(200);
    assert.equal((await status()).body.state, 'waiting');
    runtime = await startWorker(options, name, join(tmpdir(), name));
    for (let i = 0; i < 100; i++) {
      if ((await status()).body.state === 'completed') break;
      await delay(100);
    }
    assert.equal((await status()).body.state, 'completed');
    const job = await queue.getJob(id);
    assert.equal(job.data.requestId, headers['x-request-id']);
    assert.deepEqual(await Promise.all([deliver(db, job), deliver(db, job)]), [
      { inserted: false },
      { inserted: false },
    ]);
    const { body } = await http
      .get('/notifications/inbox/' + recipient)
      .set('X-API-Key', key)
      .expect(200);
    assert.equal(body.length, 1);
    assert.equal(body[0].id, id);
  } finally {
    await runtime?.shutdown();
    await app.close();
    await queue.obliterate();
    await queue.close();
    await db.notification.deleteMany({ where: { recipientId: recipient } });
    await db.recipient.deleteMany({ where: { id: recipient } });
    await db.$disconnect();
  }
});
