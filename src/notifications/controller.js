import { Controller, Get, Post, Req, Redirect, HttpCode } from '@nestjs/common';
import { authenticate } from '../middleware.js';

// Apply Nest decorators directly so Node can run ESM without transpilation.
export function controller(service, accounts) {
  class NotificationsController {
    root() {}
    health() {
      return service.health();
    }
    async create(req) {
      const job = await service.create(
        authenticate(accounts, req),
        req.body,
        req.id,
      );
      req.log.info({ requestId: req.id, jobId: job.id }, 'Notification queued');
      return job;
    }
    status(req) {
      return service.status(authenticate(accounts, req), req.params.id);
    }
    inbox(req) {
      return service.inbox(authenticate(accounts, req), req.params.recipient);
    }
  }
  const proto = NotificationsController.prototype;
  function route(name, ...decorators) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name);
    for (const decorate of decorators) decorate(proto, name, descriptor);
    Req()(proto, name, 0);
  }
  route('root', Get(), Redirect('/api', 302));
  route('health', Get('health'));
  route('create', Post('notifications'), HttpCode(202));
  route('status', Get('notifications/:id'));
  route('inbox', Get('notifications/inbox/:recipient'));
  Controller()(NotificationsController);
  return NotificationsController;
}
