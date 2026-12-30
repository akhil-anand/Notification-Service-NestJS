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
  // ON CONFLICT DO NOTHING avoids rewriting popular recipients on every job.
  const [, result] = await db.$transaction([
    db.recipient.createMany({
      data: [{ id: recipient }],
      skipDuplicates: true,
    }),
    db.notification.createMany({
      data: [
        { id, recipientId: recipient, message, createdAt: new Date(timestamp) },
      ],
      skipDuplicates: true,
    }),
  ]);
  return { inserted: result.count === 1 };
}
