// Only allow operational metadata into logs. Older jobs may lack a request ID.
function fields(job) {
  return {
    jobId: job?.id,
    requestId: job?.data?.requestId,
    attempts: job?.attemptsMade,
    maxAttempts: job?.opts?.attempts,
  };
}
export function observeDelivery(worker, log) {
  worker.on('active', (job) =>
    log.debug(
      { ...fields(job), ageMs: Date.now() - job.timestamp },
      'Delivery started',
    ),
  );
  worker.on('completed', (job, result) =>
    log.info(
      {
        inserted: result?.inserted,
        ...fields(job),
        durationMs: job.finishedOn - job.processedOn,
        ageMs: job.finishedOn - job.timestamp,
      },
      'Delivered',
    ),
  );
  worker.on('failed', (job, error) =>
    log.error({ ...fields(job), type: error.name }, 'Delivery attempt failed'),
  );
  worker.on('stalled', (id) => log.warn({ jobId: id }, 'Worker lost job lock'));
  worker.on('error', (error) =>
    log.error({ type: error.name }, 'Worker error'),
  );
}
