import { randomBytes } from 'node:crypto';
import { writeFileSync, readFileSync } from 'node:fs';
const password = randomBytes(24).toString('hex');
const keys = [{ role: 'admin', key: randomBytes(32).toString('hex') }];
const env = readFileSync('.env.example', 'utf8')
  .replace('POSTGRES_PASSWORD=', 'POSTGRES_PASSWORD=' + password)
  .replace(
    'DATABASE_URL=',
    'DATABASE_URL=postgresql://notifications:' +
      password +
      '@127.0.0.1:55432/notifications',
  )
  .replace('API_KEYS=[]', "API_KEYS='" + JSON.stringify(keys) + "'");
writeFileSync('.env', env, { flag: 'wx', mode: 0o600 });
