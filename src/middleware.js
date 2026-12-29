import { randomUUID, timingSafeEqual } from 'node:crypto';
import { UnauthorizedException, HttpException } from '@nestjs/common';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import pinoHttp from 'pino-http';

export function authenticate(accounts, req) {
  const token = Buffer.from(req.get('x-api-key') ?? '');
  const account = accounts.find(
    ({ key }) =>
      Buffer.byteLength(key) === token.length &&
      timingSafeEqual(Buffer.from(key), token),
  );
  if (!account) throw new UnauthorizedException();
  return account;
}
export class ErrorFilter {
  catch(error, host) {
    const http = host.switchToHttp();
    const req = http.getRequest();
    const known = error instanceof HttpException;
    const status = known ? error.getStatus() : 503;
    if (status >= 500) req.log.error({ type: error.name }, 'Request failed');
    http
      .getResponse()
      .status(status)
      .json({
        statusCode: status,
        message: known ? error.message : 'Service unavailable',
        requestId: req.id,
      });
  }
}
export function middleware(app, options) {
  app.use(
    pinoHttp({
      level: options.level,
      genReqId(req, res) {
        const id = randomUUID();
        res.setHeader('X-Request-ID', id);
        return id;
      },
      serializers: { req: (req) => ({ id: req.id, method: req.method }) },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
    }),
  );
  app.enableCors({ origin: options.origin, exposedHeaders: ['X-Request-ID'] });
  app.use(
    '/notifications',
    rateLimit({
      limit: 100,
      windowMs: 60000,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );
  app.useGlobalFilters(new ErrorFilter());
}
