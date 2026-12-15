import { z } from 'zod';

const list = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3100),
    DATABASE_URL: z.string().min(1),
    /** Public origin of the Hub, e.g. https://hub.example.com:9445 (used for cookies and webhook URLs). */
    APP_ORIGIN: z.url(),
    AUTH_MODE: z.enum(['supabase', 'dev']).default('supabase'),
    SUPABASE_URL: z.url().optional(),
    SUPABASE_PUBLISHABLE_KEY: z.string().optional(),
    AUTH_ALLOWED_EMAILS: list,
    AUTH_ALLOWED_EMAIL_DOMAINS: list,
    BOOTSTRAP_ADMIN_EMAILS: list,
    /** 32-byte key, base64, that encrypts saved Azure/Figma tokens. */
    HUB_ENCRYPTION_KEY: z.string().min(40),
    STORAGE_DIR: z.string().default('./data/uploads'),
    ORG_NAME: z.string().default('CORE Design'),
    /** Read-only connections to the other apps' databases, for analytics (optional). */
    ANALYTICS_AI_STUDIO_DATABASE_URL: z.string().startsWith('postgres').optional(),
    ANALYTICS_PIXEL_DATABASE_URL: z.string().startsWith('postgres').optional(),
    /** Minutes between automatic syncs (Azure and analytics). 0 turns them off. */
    SYNC_EVERY_MINUTES: z.coerce.number().int().min(0).max(1440).default(30),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  })
  .superRefine((env, ctx) => {
    if (env.AUTH_MODE === 'dev' && env.NODE_ENV === 'production')
      ctx.addIssue({ code: 'custom', message: 'AUTH_MODE=dev is not allowed in production' });
    if (env.AUTH_MODE === 'supabase' && (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY))
      ctx.addIssue({
        code: 'custom',
        message: 'SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required',
      });
    if (Buffer.from(env.HUB_ENCRYPTION_KEY, 'base64').length !== 32)
      ctx.addIssue({ code: 'custom', message: 'HUB_ENCRYPTION_KEY must be 32 bytes, base64' });
  });

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Empty values (KEY= in compose or .env) mean "not set".
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v !== undefined && v !== ''),
  );
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`);
    throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  }
  return parsed.data;
}
