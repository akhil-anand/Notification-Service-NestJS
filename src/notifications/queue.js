import { randomUUID } from 'node:crypto';

// Only this adapter needs to understand BullMQ's producer and job APIs.
export class DeliveryQueue {
  constructor(queue) {
    this.queue = queue;
  }
  async enqueue(data) {
    const job = await this.queue.add('deliver', data, {
      jobId: randomUUID(),
      attempts: 4,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: 1000,
      removeOnFail: 1000,
    });
    return { id: job.id };
  }
  async lookup(id) {
    const job = await this.queue.getJob(id);
    if (!job) return null;
    return {
      recipient: job.data.recipient,
      state: await job.getState(),
      attempts: job.attemptsMade,
    };
  }
}
