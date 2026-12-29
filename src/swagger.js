import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
export function swagger(app) {
  const doc = new DocumentBuilder()
    .setTitle('Notification Service')
    .setVersion('1.0')
    .setDescription(
      'Use Authorize with your local API key from .env. Send a message, check the job ID, then read the inbox.',
    )
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-API-Key' }, 'key')
    .build();
  const security = [{ key: [] }];
  const errors = {
    401: { description: 'Missing or invalid API key' },
    403: { description: 'Insufficient permissions' },
    429: { description: 'Rate limit reached' },
    503: { description: 'Dependency unavailable' },
  };
  const path = (name) => [
    {
      in: 'path',
      name,
      required: true,
      schema: { type: 'string' },
      example: name === 'recipient' ? 'demo' : '1',
    },
  ];
  const json = (schema) => ({ 'application/json': { schema } });
  const str = { type: 'string' };
  const object = (properties) => ({
    type: 'object',
    properties,
    required: Object.keys(properties),
  });
  const delivery = object({
    recipient: { ...str, pattern: '^[a-zA-Z0-9_-]{1,80}$', example: 'demo' },
    message: {
      ...str,
      minLength: 1,
      maxLength: 2000,
      example: 'Your order has shipped',
    },
  });
  doc.paths = {
    '/health': {
      get: {
        summary: 'Check PostgreSQL and Redis',
        responses: { 200: { description: 'Ready' }, 503: errors[503] },
      },
    },
    '/notifications': {
      post: {
        summary: 'Queue an in-app notification',
        security,
        requestBody: {
          required: true,
          content: json({ ...delivery, additionalProperties: false }),
        },
        responses: {
          202: { description: 'Queued', content: json(object({ id: str })) },
          400: { description: 'Invalid message' },
          ...errors,
        },
      },
    },
    '/notifications/{id}': {
      get: {
        summary: 'Check job status',
        security,
        parameters: path('id'),
        responses: {
          200: {
            description: 'Job status',
            content: json(
              object({ id: str, state: str, attempts: { type: 'integer' } }),
            ),
          },
          404: { description: 'Unknown or expired job' },
          ...errors,
        },
      },
    },
    '/notifications/inbox/{recipient}': {
      get: {
        summary: 'Read the latest 100 messages',
        security,
        parameters: path('recipient'),
        responses: {
          200: {
            description: 'Newest first',
            content: json({
              type: 'array',
              items: object({
                id: str,
                message: str,
                createdAt: { type: 'integer', format: 'int64' },
              }),
            }),
          },
          400: { description: 'Invalid recipient' },
          ...errors,
        },
      },
    },
  };
  SwaggerModule.setup('api', app, doc);
}
