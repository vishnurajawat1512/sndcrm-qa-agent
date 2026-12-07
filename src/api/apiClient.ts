import fs from 'fs';
import path from 'path';
import { request, type APIRequestContext } from 'playwright';
import { credentials, ENV, type Role } from '../../config/env';
import { MemoryGraph } from '../core/memoryGraph';
import { GraphQLSchema, INTROSPECTION_QUERY } from './schema';

export interface Session {
  accessToken: string;
  franchiseeId: string;
  user: { userId: string; email: string; firstName?: string; lastName?: string; roleId?: string; permissions?: string[] };
  savedAt: number;
}

export interface ApiResult<T = any> {
  status: number;
  ms: number;
  body: T;
}

export interface GqlResult<T = any> extends ApiResult {
  data?: T;
  errors?: { message: string }[];
}

export interface OpOptions {
  /** Depth of the auto-generated selection set (default 3). */
  depth?: number;
  /** Explicit selection set; overrides auto-generation. */
  select?: string;
  /** Return `{ status, errors, payload }` instead of throwing on errors / success:false. */
  allowFailure?: boolean;
  /** Disable self-healing of unresolvable fields (used by contract tests). */
  strict?: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly result: ApiResult,
  ) {
    super(message);
  }
}

/**
 * REST + GraphQL client on top of Playwright's APIRequestContext.
 * Sessions are cached on disk per role because /api/auth/login is rate limited (HTTP 429).
 */
export class ApiClient {
  /** Non-null fields the server returned null for (found while self-healing queries). */
  static readonly contractViolations = new Set<string>();
  readonly calls: { op: string; status: number; ms: number }[] = [];
  private schema?: GraphQLSchema;

  private constructor(
    readonly ctx: APIRequestContext,
    readonly session: Session,
    private readonly memory = MemoryGraph.instance(),
  ) {}

  static sessionFile(role: Role) {
    return path.join(ENV.paths.auth, `${role}.session.json`);
  }

  static async rawLogin(email: string, password: string): Promise<ApiResult & { retryAfter?: number }> {
    const ctx = await request.newContext({ baseURL: ENV.apiUrl });
    const t0 = Date.now();
    const res = await ctx.post('/api/auth/login', { data: { email, password } });
    const body = await res.json().catch(async () => res.text());
    const retryAfter = Number(res.headers()['retry-after']) || undefined;
    await ctx.dispose();
    return { status: res.status(), ms: Date.now() - t0, body, retryAfter };
  }

  static async login(role: Role, { fresh = false } = {}): Promise<ApiClient> {
    const { email, password } = credentials(role);
    return ApiClient.loginWith(role, email, password, { fresh });
  }

  /**
   * Logs in any user (e.g. Super Admin or a single-franchisee isolation user) and caches the
   * session under `.auth/<key>.session.json`, like the role logins.
   */
  static async loginWith(key: string, email: string, password: string, { fresh = false } = {}): Promise<ApiClient> {
    if (!email || !password) throw new Error(`Missing credentials for "${key}" – set them in .env`);
    const file = path.join(ENV.paths.auth, `${key}.session.json`);
    let session: Session | undefined;
    if (!fresh && fs.existsSync(file)) {
      const s: Session = JSON.parse(fs.readFileSync(file, 'utf8'));
      // Reuse the token until it nearly expires: a fresh login costs an SMS code for 2FA accounts.
      const exp = tokenExpiry(s.accessToken);
      const fresh = exp ? exp - Date.now() > 10 * 60_000 : Date.now() - s.savedAt < ENV.authCacheMinutes * 60_000;
      if (fresh && s.user?.email?.toLowerCase() === email.toLowerCase()) session = s;
    }
    if (!session) {
      let res = await ApiClient.rawLogin(email, password);
      // 10 logins per window; honour Retry-After (capped) instead of hammering the endpoint
      for (let attempt = 1; res.status === 429 && attempt <= 2; attempt++) {
        const waitS = Math.min(res.retryAfter ?? 60, Number(process.env.MAX_RATE_LIMIT_WAIT_S ?? 360));
        console.warn(`[api] login rate-limited, waiting ${waitS}s (Retry-After)`);
        await new Promise((r) => setTimeout(r, waitS * 1000 + 1000));
        res = await ApiClient.rawLogin(email, password);
      }
      if (res.status === 200 && !res.body?.accessToken && /2fa|mfa|otp|verif/i.test(JSON.stringify(res.body))) {
        throw new ApiError(`Login for ${key} needs a 2FA code (the account has two-factor authentication on); a code was texted to its phone. Refresh .auth/${key}.session.json from a browser login instead of logging in from tests.`, res);
      }
      if (res.status !== 200 || !res.body?.accessToken) throw new ApiError(`Login failed for ${key}: HTTP ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`, res);
      session = { accessToken: res.body.accessToken, franchiseeId: res.body.franchiseeId, user: res.body.user, savedAt: Date.now() };
      fs.mkdirSync(ENV.paths.auth, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(session));
    }
    const ctx = await request.newContext({
      baseURL: ENV.apiUrl,
      extraHTTPHeaders: {
        authorization: `Bearer ${session.accessToken}`,
        // Platform users (Super Admin) may have no selected franchisee
        ...(session.franchiseeId ? { 'x-franchisee-id': session.franchiseeId } : {}),
        origin: ENV.baseUrl,
      },
    });
    return new ApiClient(ctx, session, MemoryGraph.instance());
  }

  get franchiseeId() {
    return this.session.franchiseeId;
  }

  /** Reuses the authenticated user while selecting one of their tenant memberships. */
  async forFranchisee(franchiseeId: string): Promise<ApiClient> {
    if (!franchiseeId) throw new Error('A franchisee ID is required for a scoped API client');
    const ctx = await request.newContext({
      baseURL: ENV.apiUrl,
      extraHTTPHeaders: {
        authorization: `Bearer ${this.session.accessToken}`,
        'x-franchisee-id': franchiseeId,
        origin: ENV.baseUrl,
      },
    });
    return new ApiClient(ctx, { ...this.session, franchiseeId }, this.memory);
  }

  private track(op: string, status: number, ms: number, error?: boolean) {
    this.calls.push({ op, status, ms });
    const id = `api:direct:${op}`;
    this.memory.upsertNode(id, 'api', { lastStatus: status, lastMs: ms }, op);
    this.memory.bump(id, 'api', 'calls');
    if (error) this.memory.bump(id, 'api', 'errors');
  }

  async rest<T = any>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, data?: unknown): Promise<ApiResult<T>> {
    const t0 = Date.now();
    const res = await this.ctx.fetch(url, { method, data });
    const body = await res.json().catch(async () => res.text());
    const out = { status: res.status(), ms: Date.now() - t0, body };
    this.track(`${method} ${url}`, out.status, out.ms, out.status >= 400);
    return out;
  }

  async graphql<T = any>(query: string, variables: Record<string, unknown> = {}, operationName?: string): Promise<GqlResult<T>> {
    const t0 = Date.now();
    const res = await this.ctx.post('/graphql', { data: { query, variables, operationName } });
    const body = await res.json().catch(async () => ({ errors: [{ message: await res.text() }] }));
    const out: GqlResult<T> = { status: res.status(), ms: Date.now() - t0, body, data: body.data, errors: body.errors };
    this.track(operationName ?? query.match(/(query|mutation)\s+(\w+)/)?.[2] ?? 'anonymous', out.status, out.ms, !!out.errors?.length);
    return out;
  }

  async loadSchema(force = false): Promise<GraphQLSchema> {
    if (this.schema && !force) return this.schema;
    const cached = force ? undefined : GraphQLSchema.cached();
    if (cached) return (this.schema = cached);
    const r = await this.graphql(INTROSPECTION_QUERY, {}, 'Introspection');
    if (!r.data) throw new ApiError(`Introspection failed: ${JSON.stringify(r.errors)}`, r);
    GraphQLSchema.save(r.data);
    return (this.schema = new GraphQLSchema(r.data));
  }

  /**
   * Run any query/mutation by name; the selection set is generated from the schema.
   * Throws on GraphQL errors and on `{ success: false }` payloads unless `allowFailure`.
   */
  async op<T = any>(kind: 'query' | 'mutation', name: string, args: Record<string, unknown> = {}, opts: OpOptions = {}): Promise<T> {
    const schema = await this.loadSchema();
    // Exclusions are learned per operation so one broken record set doesn't hide fields elsewhere.
    const memId = `api-schema:exclusions:${name}`;
    schema.excluded.clear();
    if (!opts.strict) for (const e of this.memory.getNode(memId)?.props.fields ?? []) schema.excluded.add(e);
    let q = schema.build(kind, name, args, opts.depth ?? 3, opts.select);
    let r = await this.graphql(q, args, q.match(/^(query|mutation) (\w+)/)![2]);
    // Self-heal: drop fields the server cannot resolve and retry (queries only – never re-send a mutation).
    for (let i = 0; kind === 'query' && !opts.select && !opts.strict && i < 25; i++) {
      const bad = r.errors?.map((e) => e.message.match(/Cannot return null for non-nullable field (\w+)\.(\w+)/)).find(Boolean);
      if (!bad) break;
      schema.excluded.add(`${bad[1]}.${bad[2]}`);
      ApiClient.contractViolations.add(`${name}: ${bad[1]}.${bad[2]} is declared non-null but the server returned null`);
      this.memory.upsertNode(memId, 'api', { operation: name, fields: [...schema.excluded] }, `GraphQL exclusions for ${name}`);
      q = schema.build(kind, name, args, opts.depth ?? 3);
      r = await this.graphql(q, args, q.match(/^(query|mutation) (\w+)/)![2]);
    }
    schema.excluded.clear();
    const payload = r.data?.[name];
    if (!opts.allowFailure) {
      if (r.errors?.length) throw new ApiError(`${name}: ${ApiClient.describeErrors(r.errors)}`, r);
      if (payload && typeof payload === 'object' && payload.success === false) throw new ApiError(`${name}: ${payload.message}`, r);
    }
    return (opts.allowFailure ? { ...r, payload } : payload) as T;
  }

  /** GraphQL error messages plus nested validator messages (e.g. "email: Please enter a valid email"). */
  static describeErrors(errors: any[]) {
    return errors
      .map((e) => {
        const nested = e.extensions?.metadata?.error?.errors;
        const details = nested ? Object.entries(nested).map(([k, v]: [string, any]) => `${k}: ${v?.message ?? v}`) : [];
        return [e.message, ...details].join(' – ');
      })
      .join('; ');
  }

  query<T = any>(name: string, args: Record<string, unknown> = {}, opts?: OpOptions) {
    return this.op<T>('query', name, args, opts);
  }

  mutate<T = any>(name: string, args: Record<string, unknown> = {}, opts?: OpOptions) {
    return this.op<T>('mutation', name, args, opts);
  }

  async dispose() {
    await this.ctx.dispose();
  }
}

/** `exp` (ms) of a JWT, if it has one. */
function tokenExpiry(jwt: string): number | undefined {
  try {
    const exp = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).exp;
    return exp ? exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}
