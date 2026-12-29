import { readFileSync } from 'node:fs';
const last = Number(readFileSync('.worker-health', 'utf8'));
if (!Number.isFinite(last) || Date.now() - last > 30000) process.exitCode = 1;
