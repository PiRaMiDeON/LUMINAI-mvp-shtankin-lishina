import { z } from 'zod';

const schema = z.object({
  HTTP_HOST: z.string().default('127.0.0.1'),
  ALLOW_CONTAINER_BIND: z.enum(['true','false']).default('false'),
  HTTP_PORT: z.coerce.number().int().min(1).max(65535).default(3081),
  DATABASE_URL: z.string().min(1),
  LLM_MODE: z.enum(['mock','quanteex']).default('mock'),
  QUANTEEX_API_KEY: z.string().optional(),
  QUANTEEX_MODEL: z.string().default('gpt-6-luna'),
  QUANTEEX_BASE_URL: z.string().url().default('https://api.quanteex.com/v1'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(180000).default(90000),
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
  if (parsed.data.LLM_MODE === 'quanteex' && !parsed.data.QUANTEEX_API_KEY) {
    throw new Error('QUANTEEX_API_KEY is required when LLM_MODE=quanteex.');
  }
  return parsed.data;
}
