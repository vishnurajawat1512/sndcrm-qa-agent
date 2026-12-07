import 'dotenv/config';

// Dates in tests are built in the account timezone so UI times match regardless of the machine's zone.
process.env.TZ = process.env.ACCOUNT_TIMEZONE ?? 'America/Los_Angeles';

export type Role = 'admin' | 'dispatch' | 'manager';
export type IsolationTenantKey = 'A' | 'B';

const isolationRole = (value: string | undefined, key: IsolationTenantKey): Role => {
  const role = value ?? (key === 'A' ? 'dispatch' : 'manager');
  if (role !== 'admin' && role !== 'dispatch' && role !== 'manager') {
    throw new Error(`ISOLATION_TENANT_${key}_ROLE must be admin, dispatch, or manager`);
  }
  return role;
};

const flag = (v: string | undefined, dflt: boolean) => (v === undefined ? dflt : v.toLowerCase() === 'true');

export const ENV = {
  name: process.env.TEST_ENV ?? 'staging',
  baseUrl: (process.env.BASE_URL ?? '').replace(/\/$/, ''),
  apiUrl: (process.env.API_URL ?? '').replace(/\/$/, ''),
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
  isolationTenants: {
    A: {
      id: process.env.ISOLATION_TENANT_A_ID ?? '',
      name: process.env.ISOLATION_TENANT_A_NAME ?? '',
      role: isolationRole(process.env.ISOLATION_TENANT_A_ROLE, 'A'),
    },
    B: {
      id: process.env.ISOLATION_TENANT_B_ID ?? '',
      name: process.env.ISOLATION_TENANT_B_NAME ?? '',
      role: isolationRole(process.env.ISOLATION_TENANT_B_ROLE, 'B'),
    },
  },
  /**
   * Optional logins for isolation scenarios. A single-tenant user belongs ONLY to that franchisee
   * (the strict outsider check); scenarios needing an unset login are skipped, not failed.
   */
  isolationUsers: {
    superAdmin: { email: process.env.SUPER_ADMIN_EMAIL ?? '', password: process.env.SUPER_ADMIN_PASSWORD ?? '' },
    singleTenantA: { email: process.env.ISOLATION_A_ONLY_EMAIL ?? '', password: process.env.ISOLATION_A_ONLY_PASSWORD ?? '' },
    singleTenantB: { email: process.env.ISOLATION_B_ONLY_EMAIL ?? '', password: process.env.ISOLATION_B_ONLY_PASSWORD ?? '' },
  },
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
