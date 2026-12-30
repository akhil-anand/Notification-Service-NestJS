import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { createNotificationsService } from '../src/notifications/factory.js';
import { deliver } from '../src/repository.js';

const accounts = ['admin', 'reader', 'sender'].map((role) => ({
  role,
  key: randomBytes(32).toString('hex'),
  recipient: 'demo',
}));
const env = {
  API_KEYS: JSON.stringify(accounts),
  DATABASE_URL: 'postgresql://localhost/test',
  LOG_LEVEL: 'silent',
};
const options = config(env);
const [admin, reader, sender] = accounts.map((a) => a.key);
const body = { recipient: 'demo', message: 'hello' };
const queue = {
  add: async (name, data, opts) => {
    assert.equal(name, 'deliver');
    const { requestId, ...payload } = data;
    assert.match(requestId, /^[a-f0-9-]{36}$/);
    assert.deepEqual(payload, body);
    assert.equal(opts.attempts, 4);
    return { id: opts.jobId };
  },
  getJob: async (id) =>
    id === '2'
      ? null
      : { data: body, attemptsMade: 1, getState: async () => 'completed' },
};
const db = {
  $queryRawUnsafe: async () => 1,
  notification: {
    findMany: async () => [
      { id: '3', message: 'new', createdAt: new Date(200) },
    ],
  },
};
const redis = {
  ping: async () => 'PONG',
  zrevrange: async () => [
    JSON.stringify({ id: '1', message: 'old', createdAt: 100 }),
  ],
};
const service = createNotificationsService(queue, db, redis);
const app = await createApp(service, options);
await app.init();
after(() => app.close());
const http = request(app.getHttpServer());
const send = (key, data) =>
  http.post('/notifications').set('x-api-key', key).send(data);
const get = (key, path) =>
  http.get('/notifications/' + path).set('x-api-key', key);

test('rejects invalid environments', () => {
  for (const change of [
    { PORT: 0 },
    { API_KEYS: 'bad' },
    { API_KEYS: '[]' },
    { API_KEYS: JSON.stringify([accounts[0], accounts[0]]) },
  ])
    assert.throws(() => config({ ...env, ...change }));
});
test('root opens working Swagger docs and real health checks', async () => {
  await http.get('/').expect(302).expect('Location', '/api');
  await http
    .get('/api')
    .expect(200)
    .expect(/swagger-ui/);
  const spec = await http.get('/api-json').expect(200);
  assert.ok(spec.body.paths['/notifications'].post);
  await http
    .get('/health')
    .set('Origin', options.origin)
    .expect('access-control-allow-origin', options.origin)
    .expect('x-request-id', /.+/)
    .expect(200, { status: 'ok' });
});
test('authentication and sender scope', async () => {
  await http.post('/notifications').send(body).expect(401);
  await send('x'.repeat(64), body).expect(401);
  await send(reader, body).expect(403);
  await send(sender, { ...body, recipient: 'other' }).expect(403);
  await send(sender, { ...body, message: ' ' }).expect(400);
  await send(sender, { ...body, message: 'hi\0' }).expect(400);
  const result = await send(sender, { ...body, message: ' hello ' }).expect(
    202,
  );
  assert.match(result.body.id, /^[a-f0-9-]{36}$/);
  await get(reader, result.body.id).expect(200);
});
test('status supports old IDs and protects unrelated recipients', async () => {
  await get(admin, '1').expect(200, {
    id: '1',
    state: 'completed',
    attempts: 1,
  });
  await get(reader, '2').expect(404);
  await get(admin, 'invalid').expect(404);
  await assert.rejects(
    service.status({ role: 'reader', recipient: 'other' }, '1'),
    { status: 404 },
  );
});
test('inbox merges old messages and applies access control', async () => {
  await get(sender, 'inbox/demo').expect(403);
  await get(reader, 'inbox/other').expect(403);
  await get(admin, 'inbox/a:b').expect(400);
  const res = await get(reader, 'inbox/demo').expect(200);
  assert.deepEqual(
    res.body.map((row) => row.id),
    ['3', '1'],
  );
});
test('dependency errors are sanitized', async (t) => {
  t.mock.method(queue, 'add', async () => {
    throw new Error('private');
  });
  await send(admin, body).expect(503);
  t.mock.method(redis, 'ping', async () => {
    throw new Error('private');
  });
  const res = await http.get('/health').expect(503);
  assert.equal(res.body.message, 'Service unavailable');
  assert.equal(res.body.requestId, res.headers['x-request-id']);
});
test('recipient and delivery share a transaction and stable key', async () => {
  const createMany = (args) => args;
  const store = {
    recipient: { createMany },
    notification: { createMany },
    $transaction: async ([recipient, job]) => {
      assert.equal(recipient.data[0].id, job.data[0].recipientId);
      assert.equal(job.data[0].id, 'job');
      assert.ok(recipient.skipDuplicates && job.skipDuplicates);
      return [{ count: 1 }, { count: 1 }];
    },
  };
  await deliver(store, { id: 'job', timestamp: 10, data: body });
});
