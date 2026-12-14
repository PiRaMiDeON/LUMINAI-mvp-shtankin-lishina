import { z } from 'zod';

const schema = z.object({
  HTTP_HOST: z.string().default('127.0.0.1'),
  ALLOW_CONTAINER_BIND: z.enum(['true','false']).default('false'),
  HTTP_PORT: z.coerce.number().int().min(1).max(65535).default(3081),
  WORKER_HOST: z.string().default('127.0.0.1'),
  WORKER_PORT: z.coerce.number().int().min(1).max(65535).default(3082),
  WORKER_TOKEN: z.string().min(32),
  DATABASE_URL: z.string().min(1),
  DAILY_ORDER_CAP: z.coerce.number().int().min(0).default(20),
  JOB_LEASE_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  MAX_REQUEST_BYTES: z.coerce.number().int().min(1024).max(1048576).default(262144),
  ALLOWED_ORIGINS: z.string().default('http://127.0.0.1:3081'),
});

export type Config = z.infer<typeof schema>;
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid configuration: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  if (parsed.data.HTTP_HOST !== '127.0.0.1' && parsed.data.HTTP_HOST !== 'localhost' && !(parsed.data.HTTP_HOST === '0.0.0.0' && parsed.data.ALLOW_CONTAINER_BIND === 'true')) {
    throw new Error('HTTP_HOST must be loopback; do not expose the unauthenticated panel.');
  }
  if (parsed.data.HTTP_PORT === parsed.data.WORKER_PORT && parsed.data.HTTP_HOST === parsed.data.WORKER_HOST) {
    throw new Error('HTTP and worker listeners must use different addresses or ports.');
  }
  if (parsed.data.WORKER_HOST === '127.0.0.1' || parsed.data.WORKER_HOST === 'localhost') {
    throw new Error('WORKER_HOST must be reachable only on the private network and never share the browser listener.');
  }
  return parsed.data;
}
