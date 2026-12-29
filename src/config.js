import { z } from 'zod';
export const recipient = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
export const payload = z.strictObject({
  recipient,
  message: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine((s) => !s.includes('\0')),
});
const port = z.coerce.number().int().min(1).max(65535);
const keys = z
  .array(
    z
      .object({
        key: z.string().min(32),
        role: z.enum(['admin', 'sender', 'reader']),
        recipient: recipient.optional(),
      })
      .refine((k) => k.role === 'admin' || k.recipient),
  )
  .min(1);
export function config(env) {
  const options = z
    .object({
      PORT: port.default(3100),
      REDIS_HOST: z.string().min(1).default('127.0.0.1'),
      REDIS_PORT: port.default(6379),
      REDIS_PASSWORD: z.string().optional(),
      DATABASE_URL: z
        .string()
        .url()
        .regex(/^postgres(ql)?:/),
      LOG_LEVEL: z
        .enum(['silent', 'info', 'error', 'warn', 'debug'])
        .default('info'),
      CORS_ORIGIN: z.string().url().default('http://localhost:3100'),
      API_KEYS: z.string(),
    })
    .safeParse(env);
  if (!options.success)
    throw new Error(
      'Invalid environment: ' +
        options.error.issues.map((i) => i.path.join('.')).join(', '),
    );
  const o = options.data;
  let parsed;
  try {
    parsed = JSON.parse(o.API_KEYS);
  } catch {
    throw new Error('Invalid API_KEYS JSON');
  }
  const accounts = keys.safeParse(parsed);
  if (
    !accounts.success ||
    new Set(accounts.data.map((a) => a.key)).size !== accounts.data.length
  )
    throw new Error('Invalid API_KEYS accounts');
  return {
    port: o.PORT,
    url: o.DATABASE_URL,
    level: o.LOG_LEVEL,
    origin: o.CORS_ORIGIN,
    accounts: accounts.data,
    connection: {
      host: o.REDIS_HOST,
      port: o.REDIS_PORT,
      password: o.REDIS_PASSWORD || undefined,
    },
  };
}
