import { observeDelivery } from './notifications/observer.js';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { writeFile, rm } from 'node:fs/promises';
import { config } from './config.js';
import { database, deliver } from './repository.js';

export async function startWorker(
  options,
  name = 'notifications',
  file = '.worker-health',
) {
  const log = pino({ level: options.level });
  const db = database(options.url);
  const redis = new Redis({ ...options.connection, maxRetriesPerRequest: 1 });
  const worker = new Worker(name, (job) => deliver(db, job), {
    connection: options.connection,
    concurrency: 5,
  });
  redis.on('error', (err) =>
    log.error({ type: err.name }, 'Redis unavailable'),
  );
  observeDelivery(worker, log);
  async function heartbeat() {
    try {
      await Promise.all([db.$queryRawUnsafe('SELECT 1'), redis.ping()]);
      if (worker.isRunning()) await writeFile(file, String(Date.now()));
    } catch (error) {
      log.warn({ type: error.name }, 'Worker unhealthy');
    }
  }
  const timer = setInterval(heartbeat, 10000);
  await heartbeat();
  async function shutdown() {
    clearInterval(timer);
    await worker.close();
    await Promise.all([
      db.$disconnect(),
      redis.quit(),
      rm(file, { force: true }),
    ]);
  }
  return { worker, shutdown };
}
if (import.meta.main) {
  const { shutdown } = await startWorker(config(process.env));
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
