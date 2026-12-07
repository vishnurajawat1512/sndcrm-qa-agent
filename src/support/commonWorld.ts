import { setWorldConstructor, World, type IWorldOptions } from '@cucumber/cucumber';
import type { Browser, BrowserContext, Page } from 'playwright';
import { ENV, type IsolationTenantKey, type Role } from '../../config/env';
import { ApiClient } from '../api/apiClient';
import { SndApi } from '../api/sndApi';
import { BaselineStore } from '../core/baselineStore';
import { MemoryGraph } from '../core/memoryGraph';
import { NetworkRecorder } from '../core/networkRecorder';
import type { HealEvent } from '../core/smartLocator';
import { UiIntegrity } from '../core/uiIntegrity';
import type { BasePage, PageContext } from '../pages/BasePage';
import { PAGES, pageKey, type PageKey, type PageMap } from '../pages';
import * as constants from './constants';
import { evidenceEnabled, VIDEO_SIZE, type EvidenceRecorder } from './evidence';
import type { ClientData, JobData, ServiceAreaData, TeamMemberData } from './payloadBuilder';
import { PayloadBuilder } from './payloadBuilder';
import * as utils from './utils';

/** All framework constants (timeouts, routes, UI copy, selectors, rules) – also available as `this.constants`. */
export * from './constants';

/** Things created during a scenario – removed through the API in the After hook when CLEANUP=true. */
export interface Created {
  serviceAreaIds: string[];
  clientIds: string[];
  jobIds: string[];
  /** Team members added by the scenario – deactivated on cleanup. */
  userIds: string[];
  /** userId → original settings, restored after the scenario. */
  userSnapshots: Map<string, Record<string, unknown>>;
  tenantResources: { type: 'serviceArea' | 'client' | 'job' | 'user' | 'callerListEntry' | 'payment' | 'department'; id: string; franchiseeId: string }[];
}

export interface IsolationTenantData {
  key: IsolationTenantKey;
  id: string;
  name: string;
  role: Role;
  serviceArea?: ServiceAreaData & { id?: string; extractedZips?: string[] };
  member?: TeamMemberData & { userId?: string };
  client?: ClientData & { id?: string; marker?: string };
  job?: JobData & { id?: string; number?: number; clientId?: string };
  jobType?: { jobTypeId: string; name: string };
  jobSource?: { jobSourceId: string; name: string };
  /** Text of the note added to this tenant's fixture job. */
  noteMarker?: string;
}

export type IsolationIdentity = 'shared' | 'admin' | 'single-tenant';

export interface IsolationScenarioData {
  tenants: Partial<Record<IsolationTenantKey, IsolationTenantData>>;
  sharedPhone?: string;
  /** Who is acting and which franchisee they have selected. */
  viewer?: { identity: IsolationIdentity; own: IsolationTenantKey };
  /** Totals captured before activity in the other franchisee. */
  baseline?: Record<string, unknown>;
  callerEntry?: { entryId: string; phone: string; type: 'dnd' | 'blocked'; owner: IsolationTenantKey };
}

/** Scenario data shared between steps (instead of module-level globals). */
export interface ScenarioData {
  serviceArea?: ServiceAreaData & { id?: string; extractedZips?: string[] };
  member?: TeamMemberData;
  technician?: { userId: string; name: string; email: string };
  client?: ClientData & { id?: string };
  job?: JobData & { id?: string; number?: number };
  isolation?: IsolationScenarioData;
  apiResponse?: { status: number; body: any; ms: number };
  [k: string]: unknown;
}

/**
 * The commonWorld: one object per scenario that owns the browser context, all page objects,
 * API clients, the payload builder, utils, constants, the memory graph and scenario data.
 * Page objects are constructed here (lazily, one instance per scenario) from the registry in
 * src/pages/index.ts – steps never `new` a page themselves.
 */
export class CommonWorld extends World {
  static browser: Browser;

  context!: BrowserContext;
  page!: Page;
  role: Role = 'admin';
  franchiseeId = '';
  scenarioId = '';
  /** Screen recording + per-step screenshots for bug reports (see support/evidence.ts). */
  evidence?: EvidenceRecorder;
  readonly memory = MemoryGraph.instance();
  readonly network = new NetworkRecorder(this.memory);
  readonly baselines = new BaselineStore();
  readonly builder = PayloadBuilder;
  readonly utils = utils;
  readonly constants = constants;
  readonly data: ScenarioData = {};
  readonly created: Created = {
    serviceAreaIds: [],
    clientIds: [],
    jobIds: [],
    userIds: [],
    userSnapshots: new Map(),
    tenantResources: [],
  };
  readonly heals: HealEvent[] = [];
  private pageCache = new Map<PageKey, BasePage>();
  private apiCache = new Map<string, SndApi>();

  constructor(options: IWorldOptions) {
    super(options);
  }

  get pageContext(): PageContext {
    return {
      page: this.page,
      memory: this.memory,
      network: this.network,
      franchiseeId: () => this.franchiseeId,
      onHeal: (e) => {
        this.heals.push(e);
        this.attach(`AUTO-HEALED ${e.page}.${e.element} (score ${e.score}) → ${e.healedWith.xpath}`, 'text/plain');
      },
      touch: (id) => this.scenarioId && this.memory.addEdge(this.scenarioId, id, 'USES'),
    };
  }

  /** Lazily constructed page objects: `this.pages.jobForm.create(...)`. */
  get pages(): PageMap {
    return new Proxy({} as PageMap, {
      get: (_t, key: PageKey) => {
        if (!this.pageCache.has(key)) this.pageCache.set(key, new PAGES[key](this.pageContext));
        return this.pageCache.get(key);
      },
    });
  }

  pageByName(name: string): BasePage {
    return this.pages[pageKey(name)];
  }

  get integrity() {
    return new UiIntegrity(this.page, this.baselines);
  }

  async api(role: Role = this.role): Promise<SndApi> {
    if (!this.apiCache.has(role)) this.apiCache.set(role, new SndApi(await ApiClient.login(role)));
    const api = this.apiCache.get(role)!;
    this.franchiseeId ||= api.franchiseeId;
    return api;
  }

  async apiForFranchisee(role: Role, franchiseeId: string): Promise<SndApi> {
    if (!franchiseeId) throw new Error('A franchisee ID is required for a tenant-scoped API client');
    const key = `${role}:${franchiseeId}`;
    if (!this.apiCache.has(key)) {
      const base = await this.api(role);
      const client = base.franchiseeId === franchiseeId ? base.client : await base.client.forFranchisee(franchiseeId);
      this.apiCache.set(key, client === base.client ? base : new SndApi(client));
    }
    return this.apiCache.get(key)!;
  }

  /** API client for a non-role login (Super Admin, single-franchisee user), optionally scoped to a franchisee. */
  async apiForLogin(key: string, email: string, password: string, franchiseeId?: string): Promise<SndApi> {
    const cacheKey = `login:${key}:${franchiseeId ?? ''}`;
    if (!this.apiCache.has(cacheKey)) {
      const base = await ApiClient.loginWith(key, email, password);
      const client = franchiseeId && base.franchiseeId !== franchiseeId ? await base.forFranchisee(franchiseeId) : base;
      this.apiCache.set(cacheKey, new SndApi(client));
    }
    return this.apiCache.get(cacheKey)!;
  }

  async newContext(storageState?: string) {
    this.context = await CommonWorld.browser.newContext({
      baseURL: ENV.baseUrl,
      viewport: { width: 1440, height: 900 },
      timezoneId: process.env.TZ,
      storageState,
      recordVideo: process.env.VIDEO === 'true' || evidenceEnabled ? { dir: `${ENV.paths.reports}/videos`, size: VIDEO_SIZE } : undefined,
    });
    // tsx/esbuild adds __name() helpers to functions we serialise into page.evaluate
    await this.context.addInitScript({ content: 'window.__name = window.__name || ((f) => f);' });
    this.context.setDefaultTimeout(ENV.actionTimeout);
    this.context.setDefaultNavigationTimeout(ENV.navigationTimeout);
    await this.context.tracing.start({ screenshots: true, snapshots: true });
    this.page = await this.context.newPage();
    this.network.attach(this.page);
    this.pageCache.clear();
  }

  async disposeApis() {
    const clients = new Set([...this.apiCache.values()].map((a) => a.client));
    for (const client of clients) await client.dispose();
    this.apiCache.clear();
  }
}

setWorldConstructor(CommonWorld);
