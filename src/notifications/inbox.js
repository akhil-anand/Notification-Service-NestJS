const limit = 100;

export function postgresInbox(db) {
  return {
    async latest(recipient) {
      const rows = await db.notification.findMany({
        where: { recipientId: recipient },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        select: { id: true, message: true, createdAt: true },
      });
      return rows.map(({ id, message, createdAt }) => ({
        id,
        message,
        createdAt: createdAt.getTime(),
      }));
    },
  };
}

export function legacyInbox(redis) {
  return {
    async latest(recipient) {
      const rows = await redis.zrevrange('inbox:' + recipient, 0, limit - 1);
      return rows.map((row) => JSON.parse(row));
    },
  };
}

// Sources are ordered by priority. PostgreSQL wins if both contain the same job.
export function combinedInbox(...sources) {
  return {
    async latest(recipient) {
      const pages = await Promise.all(
        sources.map((source) => source.latest(recipient)),
      );
      const unique = new Map();
      for (const entry of pages.flat()) {
        if (!unique.has(entry.id)) unique.set(entry.id, entry);
      }
      return [...unique.values()]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit);
    },
  };
}
