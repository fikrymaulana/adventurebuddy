import { resolve } from 'node:path';
import { z } from 'zod';

/** The public demo packs, served when CONTENT_ROOT is not set outside production. */
const DEMO_CONTENT_ROOT = resolve(import.meta.dirname, '../../../examples/demo-content');

/**
 * Browser origins allowed in development when WEB_ORIGIN is not set: the Vite dev server (5173)
 * and `vite preview` of the production build (4173). Production requires WEB_ORIGIN.
 */
const DEVELOPMENT_WEB_ORIGINS = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
  'http://localhost:4173',
];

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
    /** Where packs come from (ADR 0007): a local directory or S3-compatible storage. */
    CONTENT_SOURCE: z.enum(['directory', 's3']).default('directory'),
    /** Directory of packs, `<root>/<contentKey>/<version>/`. Outside the repo for private content. */
    CONTENT_ROOT: z.string().min(1).optional(),
    GUEST_PACK_CHECKSUMS: z
      .string()
      .transform((value) => value.split(','))
      .pipe(
        z
          .array(z.string().regex(/^[a-f0-9]{64}$/))
          .min(1)
          .max(100),
      )
      .optional(),
    CONTENT_BUCKET: z.string().min(1).optional(),
    /** Key prefix inside the bucket, ending in `/` (or empty). */
    CONTENT_PREFIX: z
      .string()
      .regex(/^(?:[A-Za-z0-9._-]+\/)*$/, { error: 'must be empty or end with /' })
      .default(''),
    S3_REGION: z.string().min(1).optional(),
    /** Only for S3-compatible providers other than AWS. */
    S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV === 'production' && env.WEB_ORIGIN === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['WEB_ORIGIN'],
        message: 'is required in production',
      });
    }
    if (
      env.CONTENT_SOURCE === 'directory' &&
      env.NODE_ENV === 'production' &&
      env.CONTENT_ROOT === undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['CONTENT_ROOT'],
        message: 'is required in production',
      });
    }
    if (env.CONTENT_SOURCE === 's3') {
      for (const name of ['CONTENT_BUCKET', 'S3_REGION'] as const) {
        if (env[name] === undefined) {
          context.addIssue({ code: 'custom', path: [name], message: 'is required for s3 content' });
        }
      }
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
  content: ContentConfig;
  guestChecksums?: string[];
  /** Secure, `__Host-` prefixed cookies everywhere except local development and tests. */
  secureCookies: boolean;
}

export type ContentConfig =
  | { source: 'directory'; root: string }
  | {
      source: 's3';
      bucket: string;
      prefix: string;
      region: string;
      endpoint?: string;
    };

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
    ...(parsed.GUEST_PACK_CHECKSUMS ? { guestChecksums: parsed.GUEST_PACK_CHECKSUMS } : {}),
    host: parsed.API_HOST,
    port: parsed.API_PORT,
    logLevel: parsed.LOG_LEVEL,
    databaseUrl: parsed.DATABASE_URL,
    webOrigins: parsed.WEB_ORIGIN ?? DEVELOPMENT_WEB_ORIGINS,
    trustProxy: parsed.TRUST_PROXY === 'true',
    content:
      parsed.CONTENT_SOURCE === 's3'
        ? {
            source: 's3',
            bucket: parsed.CONTENT_BUCKET ?? '',
            prefix: parsed.CONTENT_PREFIX,
            region: parsed.S3_REGION ?? '',
            ...(parsed.S3_ENDPOINT ? { endpoint: parsed.S3_ENDPOINT } : {}),
          }
        : { source: 'directory', root: resolve(parsed.CONTENT_ROOT ?? DEMO_CONTENT_ROOT) },
    secureCookies: parsed.NODE_ENV === 'production',
  };
}
