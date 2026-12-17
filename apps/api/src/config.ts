import { z } from 'zod';

/** Browser origins allowed in development when WEB_ORIGIN is not set (the Vite dev server). */
const DEVELOPMENT_WEB_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173'];

const originListSchema = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  )
  .pipe(
    z
      .array(
        z
          .url({ protocol: /^https?$/ })
          .refine((origin) => URL.canParse(origin) && new URL(origin).origin === origin, {
            error: 'each origin must be scheme://host[:port] with no path',
          }),
      )
      .min(1),
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_HOST: z.string().min(1).default('127.0.0.1'),
    API_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// URL' }),
    /** Comma-separated origins the browser app is served from (state-changing request check). */
    WEB_ORIGIN: originListSchema.optional(),
    /** Set to true only behind a trusted reverse proxy, so client IPs come from X-Forwarded-For. */
    TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV === 'production' && env.WEB_ORIGIN === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['WEB_ORIGIN'],
        message: 'is required in production',
      });
    }
  });

export interface Config {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: z.infer<typeof envSchema>['LOG_LEVEL'];
  databaseUrl: string;
  webOrigins: string[];
  trustProxy: boolean;
  /** Secure, `__Host-` prefixed cookies everywhere except local development and tests. */
  secureCookies: boolean;
}

export class ConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

/**
 * Validates environment variables. Error messages name the variable and the problem but never
 * echo the supplied value, so secrets cannot leak into logs.
 */
export function loadConfig(env: Readonly<Record<string, string | undefined>>): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  const parsed = result.data;
  return {
    env: parsed.NODE_ENV,
    host: parsed.API_HOST,
    port: parsed.API_PORT,
    logLevel: parsed.LOG_LEVEL,
    databaseUrl: parsed.DATABASE_URL,
    webOrigins: parsed.WEB_ORIGIN ?? DEVELOPMENT_WEB_ORIGINS,
    trustProxy: parsed.TRUST_PROXY === 'true',
    secureCookies: parsed.NODE_ENV === 'production',
  };
}
