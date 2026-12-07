import { After, AfterAll, AfterStep, Before, BeforeAll, setDefaultTimeout, Status } from '@cucumber/cucumber';
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';
import { ENV, type Role } from '../../config/env';
import { MemoryGraph } from '../core/memoryGraph';
import { SmartLocator } from '../core/smartLocator';
import { authStorageFor } from './session';
import { CommonWorld } from './commonWorld';
import { EVIDENCE_MODE, evidenceEnabled, EvidenceRecorder } from './evidence';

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
  if (evidenceEnabled) this.evidence = new EvidenceRecorder(feature, pickle.name, gherkinDocument.feature ? lineOf(gherkinDocument, pickle) : undefined);
});

/** Line of the scenario in its feature file, so outline rows get separate bundles. */
function lineOf(doc: any, pickle: any): number | undefined {
  const ids: string[] = pickle.astNodeIds ?? [];
  for (const child of doc.feature?.children ?? []) {
    const sc = child.scenario ?? child.rule?.children?.find((c: any) => ids.includes(c.scenario?.id))?.scenario;
    if (!sc) continue;
    for (const ex of sc.examples ?? []) for (const row of ex.tableBody ?? []) if (ids.includes(row.id)) return row.location.line;
    if (ids.includes(sc.id)) return sc.location.line;
  }
  return undefined;
}

AfterStep(async function (this: CommonWorld, { result, pickleStep, gherkinDocument }) {
  if (result.status === Status.FAILED && this.page && !this.page.isClosed()) {
    this.attach(await this.page.screenshot({ fullPage: true }), 'image/png');
  }
  if (this.evidence) {
    const keyword = findKeyword(gherkinDocument, pickleStep.astNodeIds) ?? '';
    await this.evidence.step(this.page, keyword, pickleStep.text, String(result.status), result.message);
  }
});

function findKeyword(doc: any, ids: readonly string[]): string | undefined {
  const all = (doc.feature?.children ?? []).flatMap((c: any) => [c.background, c.scenario, ...(c.rule?.children ?? []).flatMap((r: any) => [r.background, r.scenario])]);
  for (const block of all) for (const st of block?.steps ?? []) if (ids.includes(st.id)) return st.keyword;
  return undefined;
}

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
    const video = this.page.video();
    await this.context.close().catch(() => undefined);
    await keepEvidence(this, pickle, failed, result?.message, apiErrors, video);
  }

  if (ENV.cleanup) await cleanup(this).catch((e) => this.attach(`Cleanup failed: ${e.message}`, 'text/plain'));
  await this.disposeApis();
  this.memory.flush();
});

async function keepEvidence(world: CommonWorld, pickle: any, failed: boolean, error: string | undefined, apiErrors: unknown[], video: ReturnType<CommonWorld['page']['video']>) {
  const ev = world.evidence;
  if (!ev) {
    if (video && process.env.VIDEO !== 'true') await video.delete().catch(() => undefined);
    return;
  }
  if (!failed && EVIDENCE_MODE !== 'all') {
    await video?.delete().catch(() => undefined);
    ev.discard();
    return;
  }
  const recording = await ev.saveVideo(video);
  ev.write({ feature: world.scenarioId.replace(/^scenario:/, '').split(' :: ')[0], scenario: pickle.name, uri: pickle.uri, tags: pickle.tags.map((t: any) => t.name), status: failed ? 'FAILED' : 'PASSED', error: error?.split('\n').slice(0, 12).join('\n'), role: world.role, baseUrl: ENV.baseUrl, backendErrors: apiErrors, recording });
  world.attach(`Evidence: ${ev.dir}${recording ? ' (screen recording + step screenshots)' : ''}`, 'text/plain');
}

async function cleanup(world: CommonWorld) {
  const { created } = world;
  if (!created.jobIds.length && !created.clientIds.length && !created.serviceAreaIds.length && !created.userIds.length && !created.userSnapshots.size && !created.tenantResources.length) return;
  const api = await world.api('admin');
  for (const id of created.jobIds) await api.deleteJob(id);
  for (const id of created.clientIds) await api.deleteClient(id);
  for (const [userId, original] of created.userSnapshots) await api.updateMember(userId, original);
  for (const userId of created.userIds)
    await api.updateMember(userId, { status: 'inactive' }).catch((e) => world.attach(`Could not deactivate ${userId}: ${e.message}`, 'text/plain'));
  for (const id of created.serviceAreaIds) await api.deleteServiceArea(id);
  for (const resource of created.tenantResources.filter((r) => r.type === 'department')) {
    const scoped = await world.apiForFranchisee('admin', resource.franchiseeId);
    await scoped.client.mutate('deleteDepartment', { departmentId: resource.id }, { allowFailure: true }).catch((e) => world.attach(`Could not delete department ${resource.id}: ${e.message}`, 'text/plain'));
  }
  for (const resource of created.tenantResources.filter((r) => r.type === 'payment')) {
    const scoped = await world.apiForFranchisee('admin', resource.franchiseeId);
    await scoped.client.mutate('deletePayment', { paymentId: resource.id }, { allowFailure: true }).catch(() => undefined);
  }
  for (const resource of created.tenantResources.filter((r) => r.type === 'callerListEntry')) {
    const scoped = await world.apiForFranchisee('admin', resource.franchiseeId);
    await scoped.client.mutate('removeCallerListEntry', { entryId: resource.id }, { allowFailure: true }).catch((e) => world.attach(`Could not remove caller-list entry ${resource.id}: ${e.message}`, 'text/plain'));
  }
  for (const resource of created.tenantResources.filter((r) => r.type === 'job')) {
    await (await world.apiForFranchisee('admin', resource.franchiseeId)).deleteJob(resource.id);
  }
  for (const resource of created.tenantResources.filter((r) => r.type === 'client')) {
    await (await world.apiForFranchisee('admin', resource.franchiseeId)).deleteClient(resource.id);
  }
  for (const resource of created.tenantResources.filter((r) => r.type === 'user')) {
    const scoped = await world.apiForFranchisee('admin', resource.franchiseeId);
    await scoped.updateMember(resource.id, { status: 'inactive' }).catch((e) => world.attach(`Could not deactivate ${resource.id} in ${resource.franchiseeId}: ${e.message}`, 'text/plain'));
  }
  for (const resource of created.tenantResources.filter((r) => r.type === 'serviceArea')) {
    await (await world.apiForFranchisee('admin', resource.franchiseeId)).deleteServiceArea(resource.id);
  }
  for (const id of [...created.jobIds, ...created.clientIds, ...created.serviceAreaIds]) world.memory.upsertNode(`data:${id}`, 'data', { cleanedUp: true });
  for (const resource of created.tenantResources) world.memory.upsertNode(`data:${resource.id}`, 'data', { cleanedUp: true });
}

AfterAll(async function () {
  await CommonWorld.browser?.close();
  const heals = SmartLocator.heals;
  fs.mkdirSync(ENV.paths.reports, { recursive: true });
  fs.writeFileSync(path.join(ENV.paths.reports, `healing-report.${process.pid}.json`), JSON.stringify({ generatedAt: new Date().toISOString(), heals }, null, 2));
  if (heals.length) console.log(`\n⚕  ${heals.length} locator(s) auto-healed – see reports/healing-report.*.json and update the page objects.`);
  MemoryGraph.instance().flush();
});
