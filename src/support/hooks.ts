import { After, AfterAll, AfterStep, Before, BeforeAll, setDefaultTimeout, Status } from '@cucumber/cucumber';
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';
import { ENV, type Role } from '../../config/env';
import { MemoryGraph } from '../core/memoryGraph';
import { SmartLocator } from '../core/smartLocator';
import { authStorageFor } from './session';
import { CommonWorld } from './commonWorld';

setDefaultTimeout(Number(process.env.STEP_TIMEOUT ?? 120_000));

BeforeAll(async function () {
  fs.mkdirSync(path.join(ENV.paths.reports, 'screenshots'), { recursive: true });
  fs.mkdirSync(path.join(ENV.paths.reports, 'traces'), { recursive: true });
  CommonWorld.browser = await chromium.launch({ headless: ENV.headless, slowMo: ENV.slowMo });
});

const roleFromTags = (tags: string[]): Role => (tags.find((t) => t.startsWith('@role:'))?.split(':')[1] as Role) ?? 'admin';

Before(async function (this: CommonWorld, { pickle, gherkinDocument }) {
  const tags = pickle.tags.map((t) => t.name);
  this.role = roleFromTags(tags);
  const feature = gherkinDocument.feature?.name ?? path.basename(pickle.uri);
  this.scenarioId = `scenario:${feature} :: ${pickle.name}`;
  this.memory.upsertNode(this.scenarioId, 'scenario', { feature, uri: pickle.uri, tags }, pickle.name);
  this.memory.upsertNode(`feature:${feature}`, 'feature', { uri: pickle.uri }, feature);
  this.memory.addEdge(`feature:${feature}`, this.scenarioId, 'HAS_SCENARIO');

  // API-only scenarios never open a browser
  if (tags.includes('@api') && !tags.includes('@ui')) return;
  await this.newContext(tags.includes('@noauth') ? undefined : authStorageFor(this.role));
});

AfterStep(async function (this: CommonWorld, { result }) {
  if (result.status === Status.FAILED && this.page && !this.page.isClosed()) {
    this.attach(await this.page.screenshot({ fullPage: true }), 'image/png');
  }
});

After(async function (this: CommonWorld, { pickle, result }) {
  const failed = result?.status === Status.FAILED;
  const node = this.memory.upsertNode(this.scenarioId, 'scenario', { lastStatus: result?.status, lastRunAt: new Date().toISOString(), lastError: failed ? result?.message?.slice(0, 500) : undefined });
  node.props.runs = (node.props.runs ?? 0) + 1;
  if (failed) node.props.failed = (node.props.failed ?? 0) + 1;

  if (this.page) {
    this.network.record(this.scenarioId);
    const apiErrors = this.network.errors();
    if (apiErrors.length) this.attach(`Backend errors during scenario:\n${JSON.stringify(apiErrors, null, 2)}`, 'text/plain');
    if (failed) {
      const safe = pickle.name.replace(/[^\w]+/g, '_').slice(0, 80);
      const trace = path.join(ENV.paths.reports, 'traces', `${safe}.zip`);
      await this.context.tracing.stop({ path: trace }).catch(() => undefined);
      this.attach(`Trace: npx playwright show-trace ${trace}`, 'text/plain');
    } else await this.context.tracing.stop().catch(() => undefined);
    await this.context.close().catch(() => undefined);
  }

  if (ENV.cleanup) await cleanup(this).catch((e) => this.attach(`Cleanup failed: ${e.message}`, 'text/plain'));
  await this.disposeApis();
  this.memory.flush();
});

async function cleanup(world: CommonWorld) {
  const { created } = world;
  if (!created.jobIds.length && !created.clientIds.length && !created.serviceAreaIds.length && !created.userIds.length && !created.userSnapshots.size) return;
  const api = await world.api('admin');
  for (const id of created.jobIds) await api.deleteJob(id);
  for (const id of created.clientIds) await api.deleteClient(id);
  for (const [userId, original] of created.userSnapshots) await api.updateMember(userId, original);
  for (const userId of created.userIds)
    await api.updateMember(userId, { status: 'inactive' }).catch((e) => world.attach(`Could not deactivate ${userId}: ${e.message}`, 'text/plain'));
  for (const id of created.serviceAreaIds) await api.deleteServiceArea(id);
  for (const id of [...created.jobIds, ...created.clientIds, ...created.serviceAreaIds]) world.memory.upsertNode(`data:${id}`, 'data', { cleanedUp: true });
}

AfterAll(async function () {
  await CommonWorld.browser?.close();
  const heals = SmartLocator.heals;
  fs.mkdirSync(ENV.paths.reports, { recursive: true });
  fs.writeFileSync(path.join(ENV.paths.reports, `healing-report.${process.pid}.json`), JSON.stringify({ generatedAt: new Date().toISOString(), heals }, null, 2));
  if (heals.length) console.log(`\n⚕  ${heals.length} locator(s) auto-healed – see reports/healing-report.*.json and update the page objects.`);
  MemoryGraph.instance().flush();
});
