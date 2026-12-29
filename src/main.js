import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { database } from './repository.js';
import { config } from './config.js';
import { createApp } from './app.js';
import { createNotificationsService } from './notifications/factory.js';

export async function startApi(options, queueName = 'notifications') {
  const logger = pino({ level: options.level });
  const db = database(options.url);
  const connection = { ...options.connection, maxRetriesPerRequest: 1 };
  const queue = new Queue(queueName, { connection });
  const redis = new Redis(connection);
  for (const client of [redis, queue])
    client.on('error', (error) =>
      logger.error({ type: error.name }, 'Redis unavailable'),
    );
  const service = createNotificationsService(queue, db, redis);
  const app = await createApp(service, options, [
    {
      provide: 'cleanup',
      useValue: {
        async onApplicationShutdown() {
          await Promise.allSettled([
            queue.close(),
            redis.quit(),
            db.$disconnect(),
          ]);
        },
      },
    },
  ]);
  app.enableShutdownHooks();
  await app.listen(options.port);
  logger.info({ port: options.port }, 'Swagger available at /api');
  return app;
}
if (import.meta.main) await startApi(config(process.env));
