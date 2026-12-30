import { dependencyProbe } from './health.js';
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
  const log = pino({
    level: options.level,
    base: { component: 'worker', queue: name, pid: process.pid },
  });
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
  const probe = dependencyProbe(db, redis);
  async function heartbeat() {
    try {
      await probe();
      if (worker.isRunning()) await writeFile(file, String(Date.now()));
    } catch (error) {
      log.warn({ type: error.name }, 'Worker unhealthy');
    }
  }
  await heartbeat();
  let active;
  const timer = setInterval(() => {
    active ??= heartbeat().finally(() => {
      active = undefined;
    });
  }, 10000);

  log.info({ concurrency: worker.opts.concurrency }, 'Worker started');
  async function shutdown() {
    clearInterval(timer);
    log.info('Draining worker');
    await active;
    await worker.close();
    await Promise.all([
      db.$disconnect(),
      redis.quit(),
      rm(file, { force: true }),
    ]);
    log.info('Worker stopped');
  }
  return { worker, shutdown };
}
if (import.meta.main) {
  const { shutdown } = await startWorker(config(process.env));
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
