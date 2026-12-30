// Share only an active probe. Every later check must test current readiness.
export function dependencyProbe(db, redis) {
  let pending;
  return function check() {
    pending ??= Promise.all([
      redis.ping(),
      db.$queryRawUnsafe('SELECT 1'),
    ]).finally(() => {
      pending = undefined;
    });
    return pending;
  };
}
