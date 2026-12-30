import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { database } from './repository.js';
import { config } from './config.js';
import { createApp } from './app.js';
import { createNotificationsService } from './notifications/factory.js';

export async function startApi(options, queueName = 'notifications') {
  const logger = pino({
    level: options.level,
    base: { component: 'api', queue: queueName, pid: process.pid },
  });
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
          logger.info('Closing API connections');
          const results = await Promise.allSettled([
            queue.close(),
            redis.quit(),
            db.$disconnect(),
          ]);
          const failures = results.filter(
            (r) => r.status === 'rejected',
          ).length;
          if (failures) logger.warn({ failures }, 'API cleanup incomplete');
          else logger.info('API connections closed');
        },
      },
    },
  ]);
  app.enableShutdownHooks();
  await app.listen(options.port);
  const { port } = app.getHttpServer().address();
  const baseUrl = `http://localhost:${port}`;
  const swaggerUrl = `${baseUrl}/api`;
  const healthUrl = `${baseUrl}/health`;
  logger.info(
    { port, baseUrl, swaggerUrl, healthUrl },
    `Notification service listening at ${baseUrl} | Swagger ${swaggerUrl} | Health ${healthUrl}`,
  );
  return app;
}
if (import.meta.main) await startApi(config(process.env));
