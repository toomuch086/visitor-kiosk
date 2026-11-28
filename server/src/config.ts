import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  /** Plain HTTP port. With HTTPS on, it only serves the certificate download and redirects to HTTPS. */
  PORT: z.coerce.number().int().default(8080),
  /** HTTPS port. Phones and tablets need HTTPS before they allow the camera. */
  HTTPS_PORT: z.coerce.number().int().default(8443),
  /** "auto" makes a local certificate on first start; "off" serves plain HTTP only (e.g. behind a proxy). */
  HTTPS: z.enum(['auto', 'off']).default('auto'),
  /** Extra names or IP addresses for the certificate, comma separated, e.g. "192.168.1.20,kiosk.local". */
  LAN_HOSTS: z.string().default(''),
  /** Where certificates live. Keep it on a volume so devices keep trusting the same certificate. */
  DATA_DIR: z.string().default('./data'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  /** Created on first start if the database has no users. */
  ADMIN_USERNAME: z.string().default('admin'),
  ADMIN_PASSWORD: z.string().optional(),
  /** How long a staff sign-in lasts, in hours. */
  SESSION_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(12),
  /** Folder with the built web app. Empty to serve the API only. */
  WEB_DIST: z.string().default(''),
  LOG_LEVEL: z.string().default('info'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  return parsed.data;
}

/** Cookies are marked Secure whenever the app is reached over HTTPS. */
export const httpsOn = (c: Config) => c.HTTPS === 'auto';
