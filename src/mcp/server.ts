#!/usr/bin/env node
/**
 * SND CRM QA agent – MCP server.
 *
 * Exposes the framework (page objects, self-healing locators, UI integrity, requirement
 * verification, API client, memory graph and the Cucumber runner) as MCP tools so an LLM agent
 * (Claude Code, Claude Desktop, …) can explore the app, keep page objects up to date and run
 * targeted regression. Logs go to stderr – stdout is the MCP protocol channel.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { z } from 'zod';
import { credentials, ENV, type Role } from '../../config/env';
import { PageInspector } from '../agent/pageInspector';
import { loadRequirement, parseRequirement, RequirementVerifier } from '../agent/requirementVerifier';
import { ApiClient } from '../api/apiClient';
import { serializable, type ElementDef } from '../core/element';
import { MemoryGraph } from '../core/memoryGraph';
import { NetworkRecorder } from '../core/networkRecorder';
import { SmartLocator } from '../core/smartLocator';
import { UiIntegrity } from '../core/uiIntegrity';
import { PAGES, createPage, pageKey } from '../pages';
import type { BasePage, PageContext } from '../pages/BasePage';
import { authStorageFor, saveAuthStorage } from '../support/session';

const log = (...a: unknown[]) => console.error('[sndcrm-qa-mcp]', ...a);
const text = (t: unknown) => ({ content: [{ type: 'text' as const, text: typeof t === 'string' ? t : JSON.stringify(t, null, 2) }] });
const fail = (e: unknown) => ({ content: [{ type: 'text' as const, text: `ERROR: ${e instanceof Error ? e.message : String(e)}` }], isError: true });

const memory = MemoryGraph.instance();

/** Single shared browser session for the agent. */
class AgentSession {
  browser?: Browser;
  context?: BrowserContext;
  page?: Page;
  network = new NetworkRecorder(memory);
  franchiseeId = '';
  apis = new Map<Role, ApiClient>();

  ctx(): PageContext {
    return { page: this.requirePage(), memory, network: this.network, franchiseeId: () => this.franchiseeId };
  }

  requirePage() {
    if (!this.page || this.page.isClosed()) throw new Error('No browser open – call open_app first');
    return this.page;
  }

  async open(role: Role, headless: boolean) {
    await this.close();
    this.browser = await chromium.launch({ headless });
    this.context = await this.browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: authStorageFor(role) });
    await this.context.addInitScript({ content: 'window.__name = window.__name || ((f) => f);' });
    this.page = await this.context.newPage();
    this.network = new NetworkRecorder(memory);
    this.network.attach(this.page);
    await this.page.goto(`${ENV.baseUrl}/login`, { waitUntil: 'domcontentloaded' });
    await this.page.waitForTimeout(1500);
    if (!/\/dashboard/.test(this.page.url())) {
      const { email, password } = credentials(role);
      const login = createPage('login', this.ctx());
      await (login as any).login(email, password);
      await this.page.waitForURL(/\/dashboard/, { timeout: 30_000 });
      await saveAuthStorage(this.context, role);
    }
    this.franchiseeId = new URL(this.page.url()).pathname.split('/')[1];
    return this.page.url();
  }

  async api(role: Role) {
    if (!this.apis.has(role)) this.apis.set(role, await ApiClient.login(role));
    return this.apis.get(role)!;
  }

  async close() {
    await this.browser?.close().catch(() => undefined);
    this.browser = this.context = this.page = undefined;
  }
}

const session = new AgentSession();
const server = new McpServer({ name: 'sndcrm-qa-agent', version: '1.0.0' });

const pageNames = Object.keys(PAGES).join(', ');
const roleSchema = z.enum(['admin', 'dispatch', 'manager']).default('admin');

// ---------------------------------------------------------------- browser
server.registerTool(
  'open_app',
  { description: 'Launch the browser and log into SND CRM staging (cached session reused when fresh).', inputSchema: { role: roleSchema, headless: z.boolean().default(true) } },
  async ({ role, headless }) => {
    try {
      return text({ url: await session.open(role, headless), franchiseeId: session.franchiseeId });
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'navigate',
  { description: `Open a registered page (${pageNames}) or a route under /<franchisee>/dashboard (e.g. "/jobs/2509").`, inputSchema: { target: z.string() } },
  async ({ target }) => {
    try {
      const page = session.requirePage();
      if (target.startsWith('/')) {
        await page.goto(`${ENV.baseUrl}/${session.franchiseeId}/dashboard${target}`, { waitUntil: 'domcontentloaded' });
        await session.network.waitForIdle(page);
      } else await createPage(target, session.ctx()).open();
      return text({ url: page.url(), title: await page.title() });
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'screenshot',
  { description: 'Take a screenshot of the current page (optionally of one element by CSS/XPath).', inputSchema: { selector: z.string().optional(), fullPage: z.boolean().default(false) } },
  async ({ selector, fullPage }) => {
    try {
      const page = session.requirePage();
      const buf = selector ? await page.locator(selector).first().screenshot() : await page.screenshot({ fullPage });
      return { content: [{ type: 'image' as const, data: buf.toString('base64'), mimeType: 'image/png' }] };
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'browser_action',
  {
    description: 'Perform a basic action on the current page using a CSS/XPath selector or a registered element ("Page.elementKey").',
    inputSchema: { action: z.enum(['click', 'fill', 'type', 'press', 'hover', 'select']), target: z.string(), value: z.string().optional() },
  },
  async ({ action, target, value }) => {
    try {
      const page = session.requirePage();
      let loc;
      const m = target.match(/^(\w+)\.(\w+)$/);
      if (m && !target.includes('/')) {
        const po = createPage(m[1], session.ctx());
        loc = await po.$(po.el[m[2]]);
      } else loc = page.locator(target).first();
      if (action === 'click') await loc.click();
      if (action === 'fill') await loc.fill(value ?? '');
      if (action === 'type') await loc.pressSequentially(value ?? '', { delay: 50 });
      if (action === 'press') await loc.press(value ?? 'Enter');
      if (action === 'hover') await loc.hover();
      if (action === 'select') await loc.selectOption(value ?? '', { force: true });
      await session.network.waitForIdle(page, 5_000);
      return text({ ok: true, url: page.url() });
    } catch (e) {
      return fail(e);
    }
  },
);

// ---------------------------------------------------------------- page objects
server.registerTool(
  'list_page_objects',
  { description: 'List registered page objects with routes, element counts and memory stats (resolved / healed / failed).', inputSchema: {} },
  async () => {
    const dummy = { page: undefined as any, memory, network: session.network, franchiseeId: () => session.franchiseeId };
    return text(
      Object.keys(PAGES).map((k) => {
        const po = createPage(k, dummy);
        const elements = Object.keys(po.el);
        const healed = elements.reduce((a, e) => a + (memory.getNode(`element:${po.name}.${e}`)?.props.healed ?? 0), 0);
        return { key: k, name: po.name, route: po.route, elements: elements.length, healed };
      }),
    );
  },
);

server.registerTool(
  'get_page_object',
  { description: 'Return the element definitions (role, label, placeholder, css, xpath, expectedText) of a page object plus learned fingerprints/xpaths from memory.', inputSchema: { page: z.string() } },
  async ({ page }) => {
    try {
      const dummy = { page: undefined as any, memory, network: session.network, franchiseeId: () => session.franchiseeId };
      const po = createPage(page, dummy);
      return text({
        name: po.name,
        route: po.route,
        elements: (Object.values(po.el) as ElementDef[]).map((d) => {
          const n = memory.getNode(`element:${po.name}.${d.key}`);
          return { ...serializable(d), learned: n ? { xpath: n.props.fingerprint?.xpath, css: n.props.fingerprint?.css, preferredStrategy: n.props.preferredStrategy, resolved: n.props.resolved, healed: n.props.healed, failed: n.props.failed, lastHealedTo: n.props.lastHealedTo } : undefined };
        }),
      });
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'inspect_page',
  { description: 'Harvest every interactive element on the current page with kind, label, text, XPath and CSS selectors.', inputSchema: { root: z.string().optional().describe('CSS root, e.g. "main main" or "[role=dialog]"'), kinds: z.array(z.string()).optional() } },
  async ({ root, kinds }) => {
    try {
      const items = await new PageInspector(session.requirePage(), memory).inspect(root);
      return text(items.filter((i) => !kinds || kinds.includes(i.kind)).map(({ classes, rect, ...rest }) => rest));
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'generate_page_object',
  { description: 'Generate TypeScript page-object code (framework conventions) for the current page. Optionally write it to src/pages/<folder>/<ClassName>.ts.', inputSchema: { className: z.string(), route: z.string(), root: z.string().default('main main'), write: z.boolean().default(false) } },
  async ({ className, route, root, write }) => {
    try {
      const insp = new PageInspector(session.requirePage(), memory);
      const code = insp.generatePageObject(className, route, await insp.inspect(root));
      if (write) {
        const folder = className.replace(/Page$/, '').replace(/^./, (c) => c.toLowerCase());
        const file = path.join('src/pages', folder, `${className}.ts`);
        if (fs.existsSync(file)) return fail(`${file} exists – refusing to overwrite`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, code);
        return text(`Written ${file}. Register it in src/pages/index.ts.\n\n${code}`);
      }
      return text(code);
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'diff_page_object',
  { description: 'Compare a registered page object with the live page: broken locators (with healed XPath suggestions), changed texts, and unmapped elements. Navigates to the page first unless stay=true.', inputSchema: { page: z.string(), stay: z.boolean().default(false) } },
  async ({ page, stay }) => {
    try {
      const po = createPage(page, session.ctx());
      if (!stay && po.route !== undefined) await po.open();
      return text(await new PageInspector(session.requirePage(), memory).diff(po));
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'heal_locator',
  { description: 'Run fingerprint-based healing for one element ("Page.elementKey") on the current page and return the healed XPath/CSS.', inputSchema: { element: z.string() } },
  async ({ element }) => {
    try {
      const [p, key] = element.split('.');
      const po = createPage(p, session.ctx());
      const def = po.el[key];
      if (!def) return fail(`${p} has no element "${key}"`);
      const before = SmartLocator.heals.length;
      const loc = await new SmartLocator(session.requirePage(), po.name, memory).heal(def, ['manual']);
      memory.flush();
      return text(loc ? SmartLocator.heals[before] : 'No candidate above threshold – the element is probably gone. Check the requirement or inspect_page.');
    } catch (e) {
      return fail(e);
    }
  },
);

// ---------------------------------------------------------------- verification
server.registerTool(
  'check_ui_integrity',
  { description: 'Run UI-integrity checks on a page: inputs editable & keep values, buttons enabled/clickable/labelled, logo loaded & visually unchanged, copy vs baseline.', inputSchema: { page: z.string(), navigate: z.boolean().default(true) } },
  async ({ page, navigate }) => {
    try {
      const po = createPage(page, session.ctx());
      if (navigate && po.route !== undefined) await po.open();
      const integ = new UiIntegrity(session.requirePage());
      const issues = [...(await integ.checkElements(po.name, po.integrityElements(), po.smart)), ...(await integ.checkTextSignature(po.name, 'main main, body'))];
      memory.flush();
      return text({ page: po.name, issues: issues.length, summary: UiIntegrity.format(issues) || 'No issues', details: issues });
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'verify_requirement',
  { description: 'Verify the current page against a requirement checklist – a file in requirements/ (name) or inline markdown (text). Returns pass/fail per item with XPaths.', inputSchema: { name: z.string().optional(), text: z.string().optional(), navigate: z.boolean().default(true) } },
  async ({ name, text: src, navigate }) => {
    try {
      const req = src ? parseRequirement(src) : loadRequirement(name!);
      const page = session.requirePage();
      if (navigate && req.route) await page.goto(`${ENV.baseUrl}/${session.franchiseeId}/dashboard${req.route}`, { waitUntil: 'domcontentloaded' });
      await session.network.waitForIdle(page);
      const report = await new RequirementVerifier(page).verify(req);
      memory.upsertNode(`req:${req.name}`, 'requirement', { passed: report.passed, failed: report.failed.length, lastRunAt: new Date().toISOString() }, req.title);
      memory.flush();
      return text(RequirementVerifier.format(report));
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'network_log',
  { description: 'API calls the UI made since the browser was opened (GraphQL operation names, status, timing, errors).', inputSchema: { errorsOnly: z.boolean().default(false), limit: z.number().default(50) } },
  async ({ errorsOnly, limit }) => text((errorsOnly ? session.network.errors() : session.network.calls).slice(-limit)),
);

// ---------------------------------------------------------------- API
server.registerTool(
  'api_operation',
  { description: 'Run any GraphQL query/mutation by name; selection set is generated from the live schema. Mutations change staging data!', inputSchema: { kind: z.enum(['query', 'mutation']), name: z.string(), args: z.record(z.string(), z.any()).default({}), depth: z.number().default(2), role: roleSchema } },
  async ({ kind, name, args, depth, role }) => {
    try {
      const api = await session.api(role);
      const filled = { ...args };
      const field = (await api.loadSchema()).field(kind, name);
      for (const a of field.args) if (/^franchiseeId$/.test(a.name) && filled[a.name] === undefined) filled[a.name] = api.franchiseeId;
      return text(await api.op(kind, name, filled, { depth, allowFailure: true }));
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'api_schema',
  { description: 'Describe a GraphQL type or operation (fields/args) from the live schema.', inputSchema: { type: z.string().optional(), operation: z.string().optional() } },
  async ({ type, operation }) => {
    try {
      const schema = await (await session.api('admin')).loadSchema();
      if (operation) {
        const kind = (() => {
          try {
            schema.field('query', operation);
            return 'query' as const;
          } catch {
            return 'mutation' as const;
          }
        })();
        return text({ kind, query: schema.build(kind, operation, Object.fromEntries(schema.field(kind, operation).args.filter((a) => a.type.kind === 'NON_NULL').map((a) => [a.name, '…'])), 1) });
      }
      return text(schema.contract([type!]));
    } catch (e) {
      return fail(e);
    }
  },
);

// ---------------------------------------------------------------- memory graph
server.registerTool(
  'memory_query',
  {
    description: 'Query the memory graph. modes: stats | impacted (scenarios touching given page/element ids) | risk (scenarios to run first) | unstable (brittle elements) | node (a node + neighbours) | find (nodes by type).',
    inputSchema: { mode: z.enum(['stats', 'impacted', 'risk', 'unstable', 'node', 'find']), ids: z.array(z.string()).optional(), type: z.string().optional(), limit: z.number().default(20) },
  },
  async ({ mode, ids, type, limit }) => {
    memory.load();
    switch (mode) {
      case 'stats':
        return text(memory.stats());
      case 'impacted':
        return text(memory.impactedScenarios(ids ?? []));
      case 'risk':
        return text(memory.riskRankedScenarios(limit));
      case 'unstable':
        return text(memory.unstableElements(limit));
      case 'node':
        return text((ids ?? []).map((id) => ({ node: memory.getNode(id), out: memory.edges({ from: id }), in: memory.edges({ to: id }) })));
      case 'find':
        return text(memory.nodes(type).slice(0, limit));
    }
  },
);

// ---------------------------------------------------------------- test runner
function runCucumber(args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const child = spawn('npx', ['cucumber-js', ...args], { cwd: process.cwd(), env: process.env, shell: false });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

function summarizeReport() {
  const f = path.join(ENV.paths.reports, 'cucumber-report.json');
  if (!fs.existsSync(f)) return undefined;
  const features = JSON.parse(fs.readFileSync(f, 'utf8'));
  const scenarios: { feature: string; scenario: string; status: string; failedStep?: string; error?: string }[] = [];
  for (const feat of features)
    for (const el of feat.elements ?? []) {
      const failed = el.steps.find((s: any) => s.result.status === 'failed');
      const status = failed ? 'failed' : el.steps.every((s: any) => s.result.status === 'passed' || s.keyword.trim() === 'After' || s.keyword.trim() === 'Before') ? 'passed' : 'skipped/undefined';
      scenarios.push({ feature: feat.name, scenario: el.name, status, failedStep: failed ? `${failed.keyword}${failed.name ?? ''}` : undefined, error: failed?.result.error_message?.split('\n').slice(0, 6).join('\n') });
    }
  return { total: scenarios.length, passed: scenarios.filter((s) => s.status === 'passed').length, failed: scenarios.filter((s) => s.status === 'failed'), scenarios };
}

server.registerTool(
  'run_tests',
  {
    description: 'Run Cucumber features. Use profile (smoke|ui|api|regression|integrity), a tag expression, scenario names (regex), or impacted=true to run only scenarios the memory graph links to the given page/element ids.',
    inputSchema: { profile: z.string().optional(), tags: z.string().optional(), names: z.array(z.string()).optional(), impactedIds: z.array(z.string()).optional(), paths: z.array(z.string()).optional() },
  },
  async ({ profile, tags, names, impactedIds, paths }) => {
    try {
      const args: string[] = [];
      if (profile) args.push('--profile', profile);
      if (tags) args.push('--tags', tags);
      let selected = names ?? [];
      if (impactedIds?.length) {
        memory.load();
        selected = selected.concat(memory.impactedScenarios(impactedIds).map((s) => s.scenario));
        if (!selected.length) return text('No scenarios in memory touch those ids yet – run the suite once to build the graph.');
      }
      for (const n of selected) args.push('--name', n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      if (paths?.length) args.push(...paths);
      log('running cucumber', args.join(' '));
      const { code, output } = await runCucumber(args);
      memory.load();
      return text({ exitCode: code, summary: summarizeReport(), tail: output.split('\n').slice(-25).join('\n') });
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  'triage_last_run',
  { description: 'Summarise the last Cucumber run: failures with errors, auto-healed locators to fix in page objects, and backend errors.', inputSchema: {} },
  async () => {
    const heals = fs
      .readdirSync(ENV.paths.reports)
      .filter((f) => f.startsWith('healing-report'))
      .flatMap((f) => JSON.parse(fs.readFileSync(path.join(ENV.paths.reports, f), 'utf8')).heals);
    return text({ report: summarizeReport() ?? 'no report yet', heals, unstableElements: memory.unstableElements(10) });
  },
);

server.registerTool(
  'close_app',
  { description: 'Close the agent browser.', inputSchema: {} },
  async () => {
    await session.close();
    memory.flush();
    return text('closed');
  },
);

async function main() {
  process.chdir(path.resolve(__dirname, '../..'));
  await server.connect(new StdioServerTransport());
  log('ready');
  const shutdown = async () => {
    memory.flush();
    await session.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  log(e);
  process.exit(1);
});
