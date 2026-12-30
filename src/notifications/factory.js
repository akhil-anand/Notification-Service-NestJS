import { dependencyProbe } from '../health.js';
import { NotificationsService } from './service.js';
import { DeliveryQueue } from './queue.js';
import { combinedInbox, postgresInbox, legacyInbox } from './inbox.js';

export function createNotificationsService(queue, db, redis) {
  const inbox = combinedInbox(postgresInbox(db), legacyInbox(redis));
  const checkDependencies = dependencyProbe(db, redis);
  return new NotificationsService(
    new DeliveryQueue(queue),
    inbox,
    checkDependencies,
  );
}
