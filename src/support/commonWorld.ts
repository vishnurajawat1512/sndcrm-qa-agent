import { setWorldConstructor, World, type IWorldOptions } from '@cucumber/cucumber';
import type { Browser, BrowserContext, Page } from 'playwright';
import { ENV, type Role } from '../../config/env';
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
}

/** Scenario data shared between steps (instead of module-level globals). */
export interface ScenarioData {
  serviceArea?: ServiceAreaData & { id?: string; extractedZips?: string[] };
  member?: TeamMemberData;
  technician?: { userId: string; name: string; email: string };
  client?: ClientData & { id?: string };
  job?: JobData & { id?: string; number?: number };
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
  readonly memory = MemoryGraph.instance();
  readonly network = new NetworkRecorder(this.memory);
  readonly baselines = new BaselineStore();
  readonly builder = PayloadBuilder;
  readonly utils = utils;
  readonly constants = constants;
  readonly data: ScenarioData = {};
  readonly created: Created = { serviceAreaIds: [], clientIds: [], jobIds: [], userIds: [], userSnapshots: new Map() };
  readonly heals: HealEvent[] = [];
  private pageCache = new Map<PageKey, BasePage>();
  private apiCache = new Map<Role, SndApi>();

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

  async newContext(storageState?: string) {
    this.context = await CommonWorld.browser.newContext({
      baseURL: ENV.baseUrl,
      viewport: { width: 1440, height: 900 },
      timezoneId: process.env.TZ,
      storageState,
      recordVideo: process.env.VIDEO === 'true' ? { dir: `${ENV.paths.reports}/videos` } : undefined,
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
    for (const a of this.apiCache.values()) await a.client.dispose();
    this.apiCache.clear();
  }
}

setWorldConstructor(CommonWorld);
