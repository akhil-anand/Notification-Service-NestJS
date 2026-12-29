import { execFileSync } from 'node:child_process';
import { globSync } from 'node:fs';
for (const file of globSync('src/**/*.js'))
  execFileSync(process.execPath, ['--check', file]);
