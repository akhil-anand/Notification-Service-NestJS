// Job events are diagnostic only. Delivery succeeds or fails in the processor.
export function observeDelivery(worker, log) {
  worker.on('completed', (job) => log.info({ jobId: job.id }, 'Delivered'));
  worker.on('failed', (job, error) =>
    log.error({ jobId: job?.id, type: error.name }, 'Delivery attempt failed'),
  );
  worker.on('stalled', (id) => log.warn({ jobId: id }, 'Worker lost job lock'));
  worker.on('error', (error) =>
    log.error({ type: error.name }, 'Worker error'),
  );
}
