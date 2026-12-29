import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const url = 'http://localhost:' + process.env.PORT;
const admin = JSON.parse(process.env.API_KEYS).find(
  (account) => account.role === 'admin',
);
const headers = { 'X-API-Key': admin.key, 'Content-Type': 'application/json' };
const recipient = 'smoke-' + randomUUID();
const response = await fetch(url);
assert.equal(response.url, url + '/api');
assert.match(await response.text(), /swagger-ui/);
const spec = await (await fetch(url + '/api-json')).json();
assert.ok(spec.paths['/notifications']);
const created = await fetch(url + '/notifications', {
  method: 'POST',
  headers,
  body: JSON.stringify({ recipient, message: 'Container smoke test' }),
});
assert.equal(created.status, 202);
const { id } = await created.json();
const read = async (path) =>
  (await fetch(url + '/notifications/' + path, { headers })).json();
for (let attempt = 0; attempt < 100; attempt++) {
  if ((await read(id)).state === 'completed') break;
  await delay(100);
}
assert.equal((await read(id)).state, 'completed');
const messages = await read('inbox/' + recipient);
assert.equal(messages.length, 1);
assert.equal(messages[0].id, id);
console.log('Swagger, authenticated POST, worker delivery and inbox verified');
