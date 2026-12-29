import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

export function database(connectionString) {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 3000 }),
  });
}

export async function deliver(
  db,
  { id, timestamp, data: { recipient, message } },
) {
  // The job ID stays stable across retries, including a crash after COMMIT.
  await db.$transaction([
    db.recipient.upsert({
      where: { id: recipient },
      create: { id: recipient },
      update: { id: recipient },
    }),
    db.notification.upsert({
      where: { id },
      create: {
        id,
        recipientId: recipient,
        message,
        createdAt: new Date(timestamp),
      },
      update: {},
    }),
  ]);
}
