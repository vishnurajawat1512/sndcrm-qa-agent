import 'dotenv/config';

// Dates in tests are built in the account timezone so UI times match regardless of the machine's zone.
process.env.TZ = process.env.ACCOUNT_TIMEZONE ?? 'America/Los_Angeles';

export type Role = 'admin' | 'dispatch' | 'manager';

const flag = (v: string | undefined, dflt: boolean) => (v === undefined ? dflt : v.toLowerCase() === 'true');

export const ENV = {
  name: process.env.TEST_ENV ?? 'staging',
  baseUrl: (process.env.BASE_URL ?? 'https://du637s0v9io5w.cloudfront.net').replace(/\/$/, ''),
  apiUrl: (process.env.API_URL ?? 'https://d249rp18q64v08.cloudfront.net').replace(/\/$/, ''),
  headless: flag(process.env.HEADLESS, true),
  slowMo: Number(process.env.SLOW_MO ?? 0),
  actionTimeout: Number(process.env.ACTION_TIMEOUT ?? 15_000),
  navigationTimeout: Number(process.env.NAV_TIMEOUT ?? 45_000),
  selfHeal: flag(process.env.SELF_HEAL, true),
  healThreshold: Number(process.env.HEAL_THRESHOLD ?? 0.55),
  updateBaseline: flag(process.env.UPDATE_BASELINE, false),
  cleanup: flag(process.env.CLEANUP, true),
  defaultTimezone: 'America/Los_Angeles',
  defaultTimezoneLabel: process.env.DEFAULT_TIMEZONE_LABEL ?? 'Los Angeles',
  defaultJobWindowHours: 2,
  testTechnician: process.env.TEST_TECHNICIAN ?? '',
  inviteEmailDomain: process.env.INVITE_EMAIL_DOMAIN ?? 'example.com',
  /** Auth tokens / storage state older than this are refreshed (the login API rate-limits). */
  authCacheMinutes: Number(process.env.AUTH_CACHE_MINUTES ?? 50),
  paths: {
    memory: process.env.MEMORY_PATH ?? 'memory/graph.json',
    schemaCache: 'memory/graphql-schema.json',
    baselines: `baselines/${process.env.TEST_ENV ?? 'staging'}`,
    reports: 'reports',
    auth: '.auth',
  },
};

export const USERS: Record<Role, { email: string; password: string }> = {
  admin: { email: process.env.ADMIN_EMAIL ?? '', password: process.env.ADMIN_PASSWORD ?? '' },
  dispatch: { email: process.env.DISPATCH_EMAIL ?? '', password: process.env.DISPATCH_PASSWORD ?? '' },
  manager: { email: process.env.MANAGER_EMAIL ?? '', password: process.env.MANAGER_PASSWORD ?? '' },
};

export function credentials(role: Role) {
  const c = USERS[role];
  if (!c.email || !c.password) throw new Error(`Missing credentials for role "${role}" – set them in .env`);
  return c;
}
