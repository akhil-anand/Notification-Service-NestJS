import {
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { payload, recipient } from '../config.js';

function validate(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException('Invalid notification or recipient');
  return result.data;
}
function allow(account, role, id) {
  if (
    account.role !== 'admin' &&
    (account.role !== role || account.recipient !== id)
  )
    throw new ForbiddenException();
}
export class NotificationsService {
  constructor(queue, messages, checkDependencies) {
    Object.assign(this, { queue, messages, checkDependencies });
  }
  async create(account, body, requestId) {
    const data = validate(payload, body);
    allow(account, 'sender', data.recipient);
    try {
      return await this.queue.enqueue({ ...data, requestId });
    } catch (cause) {
      throw new ServiceUnavailableException('Queue unavailable', { cause });
    }
  }
  async status(account, id) {
    if (!/^(?:[0-9]+|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.test(id))
      throw new NotFoundException();
    const job = await this.queue.lookup(id);
    if (
      !job ||
      (account.role !== 'admin' && account.recipient !== job.recipient)
    )
      throw new NotFoundException();
    return { id, state: job.state, attempts: job.attempts };
  }
  inbox(account, id) {
    validate(recipient, id);
    allow(account, 'reader', id);
    return this.messages.latest(id);
  }
  async health() {
    await this.checkDependencies();
    return { status: 'ok' };
  }
}
