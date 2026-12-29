import { database, deliver } from '../src/repository.js';
const db = database(process.env.DATABASE_URL);
try {
  await deliver(db, {
    id: 'seed-welcome',
    timestamp: Date.now(),
    data: { recipient: 'demo', message: 'Welcome to your inbox.' },
  });
} finally {
  await db.$disconnect();
}
