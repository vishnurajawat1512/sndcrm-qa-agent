/**
 * Cross-franchisee isolation matrix (API level): reads by foreign ID, tampered franchisee IDs,
 * foreign writes, totals/change signals, caller lists, Super Admin boundary and role checks.
 *
 * Every check is run from the franchisee the viewer has SELECTED (x-franchisee-id) against the
 * other franchisee's fixtures. A pass means the response carried none of the foreign fixture's
 * identifiers or markers; denial (error, success:false, null) is the expected outcome.
 */
import { Given, Then, When, type DataTable } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { ENV, type IsolationTenantKey } from '../../config/env';
import type { SndApi } from '../api/sndApi';
import type { CommonWorld, IsolationIdentity } from '../support/commonWorld';
import { foreignHits, isDenied } from '../support/isolation';
import { isolationTenants, MULTI_TENANT_UI, tenantFor } from './isolation.steps';

type Outcome = { operation: string; outcome: 'denied' | 'no foreign data' | 'LEAK' | 'inconclusive'; detail: string };

const other = (key: IsolationTenantKey): IsolationTenantKey => (key === 'A' ? 'B' : 'A');

function asKey(value: string): IsolationTenantKey {
  if (value !== 'A' && value !== 'B') throw new Error(`Unexpected isolation tenant "${value}"`);
  return value;
}

function asIdentity(value: string): IsolationIdentity {
  if (value !== 'shared' && value !== 'admin' && value !== 'single-tenant') throw new Error(`Unknown isolation identity "${value}"`);
  return value;
}

/** API client for `identity` with franchisee `key` selected, or undefined when that login is not configured. */
async function apiAs(world: CommonWorld, identity: IsolationIdentity, key: IsolationTenantKey): Promise<SndApi | undefined> {
  const tenant = tenantFor(world, key);
  if (identity === 'shared') return world.apiForFranchisee(tenant.role, tenant.id);
  if (identity === 'admin') return world.apiForFranchisee('admin', tenant.id);
  const login = key === 'A' ? ENV.isolationUsers.singleTenantA : ENV.isolationUsers.singleTenantB;
  if (!login.email || !login.password) return undefined;
  return world.apiForLogin(`isolation-only-${key}`, login.email, login.password, tenant.id);
}

function viewer(world: CommonWorld) {
  const v = world.data.isolation?.viewer;
  if (!v) throw new Error('Select an isolation viewer first ("the ... identity works in franchisee ...")');
  return v;
}

async function viewerApi(world: CommonWorld) {
  const v = viewer(world);
  const api = await apiAs(world, v.identity, v.own);
  if (!api) throw new Error(`Login for identity "${v.identity}" in ${v.own} is not configured`);
  return api;
}

/** Identifiers and markers that must never appear in a response for the other franchisee. */
function foreignNeedles(world: CommonWorld, key: IsolationTenantKey) {
  const t = tenantFor(world, key);
  if (!t.job?.id || !t.client?.id || !t.serviceArea?.id || !t.client.marker) throw new Error(`Tenant ${key} fixtures are missing`);
  return {
    ids: [t.job.id, t.client.id, t.serviceArea.id, t.member?.userId ?? ''].filter(Boolean),
    markers: [t.client.marker, t.noteMarker ?? '', t.member?.email ?? ''].filter(Boolean),
  };
}

function report(world: CommonWorld, title: string, rows: Outcome[]) {
  const width = Math.max(...rows.map((r) => r.operation.length));
  world.attach(`${title}\n${rows.map((r) => `${r.operation.padEnd(width)}  ${r.outcome.padEnd(15)}  ${r.detail}`).join('\n')}`, 'text/plain');
  const leaks = rows.filter((r) => r.outcome === 'LEAK');
  expect(leaks.map((r) => `${r.operation}: ${r.detail}`), `${title} – foreign data returned`).toEqual([]);
}

function classify(operation: string, result: { errors?: any[]; payload?: unknown }, needles: string[], markers: string[]): Outcome {
  const errorText = JSON.stringify(result.errors ?? []);
  const markerInError = markers.filter((m) => errorText.includes(m));
  if (markerInError.length) return { operation, outcome: 'LEAK', detail: `error message contains ${markerInError.join(', ')}` };
  if (isDenied(result)) return { operation, outcome: 'denied', detail: (result.errors?.[0]?.message ?? (result.payload as any)?.message ?? 'no data').slice(0, 90) };
  const hits = foreignHits(result.payload, needles);
  if (hits.length) return { operation, outcome: 'LEAK', detail: `response contains ${hits.join(', ')}` };
  return { operation, outcome: 'no foreign data', detail: 'response returned without the other franchisee’s identifiers' };
}

// ---------------------------------------------------------------- fixtures

/** Service area, assignable subcontractor, client, job and job note in one franchisee (created by its admin). */
export async function createApiFixtures(world: CommonWorld, key: IsolationTenantKey) {
  const tenant = tenantFor(world, key);
  const api = await world.apiForFranchisee('admin', tenant.id);
  const marker = world.utils.uniqueName(`Tenant${key} Fixture`);

  const area = world.builder.serviceArea().with({ name: `${marker} Area` }).build();
  const savedArea = await api.createServiceArea(area);
  world.created.tenantResources.push({ type: 'serviceArea', id: savedArea.serviceAreaId, franchiseeId: tenant.id });
  tenant.serviceArea = Object.assign(area, { id: savedArea.serviceAreaId });

  const member = world.builder.teamMember().subcontractor().build();
  await api.createSubcontractor(member);
  const user = await api.userByEmailOrName(member.email);
  if (!user?.userId) throw new Error(`Tenant ${key}: invited subcontractor ${member.email} was not returned`);
  world.created.tenantResources.push({ type: 'user', id: user.userId, franchiseeId: tenant.id });
  const [jobTypes, jobSources] = await Promise.all([api.jobTypes(), api.jobSources()]);
  const jobType = jobTypes.find((j) => j.name === 'Locksmith') ?? jobTypes[0];
  const jobSource = jobSources[0];
  if (!jobType || !jobSource) throw new Error(`Tenant ${key} needs at least one job type and job source`);
  await api.updateMember(user.userId, {
    serviceAreaIds: [savedArea.serviceAreaId],
    jobTypeIds: [jobType.jobTypeId],
    preferences: { canBeAssignedToJobs: true, dailyJobAssignmentCapacity: 10 },
  });
  tenant.member = Object.assign(member, { userId: user.userId as string });
  tenant.jobType = jobType;
  tenant.jobSource = jobSource;

  const phone = await world.utils.uniquePhone(async (p) => {
    const tenants = isolationTenants(world);
    const apis = await Promise.all((['A', 'B'] as const).map((k) => world.apiForFranchisee('admin', tenants[k].id)));
    return (await Promise.all(apis.map((a) => a.isPhoneUnused(p)))).every(Boolean);
  });
  const client = world.builder.client().with({ firstName: marker, lastName: 'Isolation', companyName: marker, phone }).build();
  const savedClient = await api.createClient(client, savedArea.serviceAreaId);
  const clientId = savedClient.client.clientId as string;
  world.created.tenantResources.push({ type: 'client', id: clientId, franchiseeId: tenant.id });
  tenant.client = Object.assign(client, { id: clientId, marker });

  const job = world.builder.job().with({
    client,
    jobType: jobType.name,
    jobSource: jobSource.name,
    description: `${marker} job`,
    technician: member.fullName,
    serviceArea: area.name,
  }).build();
  const savedJob = await api.createJob(job, {
    clientId,
    jobTypeId: jobType.jobTypeId,
    jobSourceId: jobSource.jobSourceId,
    techId: user.userId,
    serviceAreaId: savedArea.serviceAreaId,
  });
  world.created.tenantResources.push({ type: 'job', id: savedJob.jobId, franchiseeId: tenant.id });
  tenant.job = Object.assign(job, { id: savedJob.jobId, number: savedJob.jobNumber, clientId });

  // A note gives the notes/activity reads a searchable marker; it is optional for the other checks.
  const note = `${marker} private note`;
  const attempts: [string, Record<string, unknown>][] = [
    ['addJobNote', { input: { jobId: savedJob.jobId, content: note } }],
    ['createNote', { input: { jobId: savedJob.jobId, clientId, content: note, type: 'job', franchiseeId: tenant.id } }],
    ['createNote', { input: { jobId: savedJob.jobId, content: note, type: 'note', franchiseeId: tenant.id } }],
  ];
  const errors: string[] = [];
  for (const [mutation, args] of attempts) {
    const r: any = await api.client.mutate(mutation, args, { depth: 1, allowFailure: true });
    if (!isDenied(r)) {
      tenant.noteMarker = note;
      break;
    }
    errors.push(`${mutation}(${JSON.stringify(args).slice(0, 60)}…): ${r.errors?.[0]?.message ?? r.payload?.message}`);
  }
  if (!tenant.noteMarker) world.attach(`Tenant ${key}: could not add a fixture note, note markers are not checked:\n${errors.join('\n')}`, 'text/plain');
}

Given('each franchisee has isolation fixtures created through the API', MULTI_TENANT_UI, async function (this: CommonWorld) {
  await createApiFixtures(this, 'A');
  await createApiFixtures(this, 'B');
});

When('the {string} identity works in franchisee {string}', async function (this: CommonWorld, identity: string, own: string) {
  const id = asIdentity(identity);
  const key = asKey(own);
  if (!(await apiAs(this, id, key))) {
    this.attach(`Skipped: set ISOLATION_${key}_ONLY_EMAIL/PASSWORD in .env to run the single-tenant outsider check`, 'text/plain');
    return 'skipped';
  }
  this.data.isolation!.viewer = { identity: id, own: key };
});

// ---------------------------------------------------------------- reads by foreign ID

type ByIdOp = (t: { jobId: string; jobNumber: number; clientId: string; serviceAreaId: string }, ownId: string) => Record<string, unknown>;

const READ_BY_ID: Record<string, ByIdOp> = {
  getJobByJobId: (t) => ({ jobId: t.jobId }),
  getClientById: (t) => ({ clientId: t.clientId }),
  getServiceAreaById: (t) => ({ serviceAreaId: t.serviceAreaId }),
  listJobsByClientId: (t) => ({ clientId: t.clientId }),
  getNotesByJob: (t, ownId) => ({ jobId: t.jobId, franchiseeId: ownId }),
  getNotesByClient: (t, ownId) => ({ clientId: t.clientId, franchiseeId: ownId }),
  getActivityLogsByJobId: (t) => ({ jobId: t.jobId }),
  listJobAttachmentsByJobId: (t) => ({ jobId: t.jobId }),
  listJobItemsByJobId: (t) => ({ jobId: t.jobId }),
  listPaymentsByJobId: (t) => ({ jobId: t.jobId }),
  getCallHistoryByJob: (t) => ({ jobId: t.jobId }),
  getCallHistoryByClient: (t) => ({ clientId: t.clientId }),
  getAddressesByClientId: (t) => ({ clientId: t.clientId }),
  getJobByJobNumber: (t) => ({ jobNumber: t.jobNumber }),
};

Then("reading franchisee {string}'s records by ID should return none of its data:", async function (this: CommonWorld, target: string, table: DataTable) {
  const key = asKey(target);
  const v = viewer(this);
  expect(key, 'Target must be the franchisee the viewer has NOT selected').toBe(other(v.own));
  const api = await viewerApi(this);
  const t = tenantFor(this, key);
  const ownId = tenantFor(this, v.own).id;
  const { ids, markers } = foreignNeedles(this, key);
  const fixture = { jobId: t.job!.id!, jobNumber: t.job!.number!, clientId: t.client!.id!, serviceAreaId: t.serviceArea!.id! };

  const rows: Outcome[] = [];
  for (const { operation } of table.hashes()) {
    const args = READ_BY_ID[operation];
    if (!args) throw new Error(`No read-by-ID mapping for "${operation}"`);
    const result: any = await api.client.query(operation, args(fixture, ownId), { depth: 2, allowFailure: true });
    // Job numbers are per franchisee: the own franchisee's job with the same number is a legitimate answer.
    const needles = operation === 'getJobByJobNumber' ? [fixture.jobId, ...markers] : [...ids, ...markers];
    rows.push(classify(operation, result, needles, markers));
  }
  report(this, `${v.identity} in ${v.own} reading ${key}'s records by ID`, rows);
});

// ---------------------------------------------------------------- tampered franchiseeId argument

type TamperOp = { args: (foreignId: string, t: ReturnType<typeof tenantFor>) => Record<string, unknown>; aggregate?: boolean };

const TAMPERED: Record<string, TamperOp> = {
  listJobsByFranchisee: { args: (f) => ({ franchiseeId: f, limit: 100 }) },
  listClientsByFranchisee: { args: (f, t) => ({ franchiseeId: f, search: t.client!.marker, limit: 20 }) },
  getServiceAreasByFranchiseeId: { args: (f, t) => ({ franchiseeId: f, search: t.serviceArea!.name, limit: 20 }) },
  globalSearch: { args: (f, t) => ({ franchiseeId: f, search: t.client!.marker! }) },
  getJobsReport: { args: (f) => ({ franchiseeId: f, limit: 100 }) },
  getFranchiseeUsers: { args: (f, t) => ({ franchiseeId: f, search: t.member!.email, limit: 20 }) },
  getNotesByJob: { args: (f, t) => ({ franchiseeId: f, jobId: t.job!.id }) },
  getCallRecordsByFranchisee: { args: (f) => ({ franchiseeId: f, limit: 20 }) },
  getChats: { args: (f) => ({ franchiseeId: f, limit: 20 }) },
  listItemsByFranchisee: { args: (f) => ({ franchiseeId: f, limit: 20 }) },
  getJobStatusSummary: { args: (f) => ({ franchiseeId: f }), aggregate: true },
  getAllClientsStatsByFranchisee: { args: (f) => ({ franchiseeId: f }), aggregate: true },
  jobsLastChangedAt: { args: (f) => ({ franchiseeId: f }), aggregate: true },
  getInvoiceStats: { args: (f) => ({ franchiseeId: f }), aggregate: true },
  getAccountSettings: { args: (f) => ({ franchiseeId: f }), aggregate: true },
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

Then('requests that name franchisee {string} as the franchiseeId should return none of its data:', async function (this: CommonWorld, target: string, table: DataTable) {
  const key = asKey(target);
  const v = viewer(this);
  expect(key, 'Target must be the franchisee the viewer has NOT selected').toBe(other(v.own));
  const api = await viewerApi(this);
  const foreign = tenantFor(this, key);
  const own = tenantFor(this, v.own);
  const foreignAdmin = await this.apiForFranchisee('admin', foreign.id);
  const { ids, markers } = foreignNeedles(this, key);

  const rows: Outcome[] = [];
  for (const { operation } of table.hashes()) {
    const op = TAMPERED[operation];
    if (!op) throw new Error(`No tampered-franchisee mapping for "${operation}"`);
    const tampered: any = await api.client.query(operation, op.args(foreign.id, foreign), { depth: 2, allowFailure: true });
    if (!op.aggregate) {
      rows.push(classify(operation, tampered, [...ids, ...markers], markers));
      continue;
    }
    // Aggregates carry no IDs: compare with what each franchisee genuinely returns.
    if (isDenied(tampered)) {
      rows.push(classify(operation, tampered, [], markers));
      continue;
    }
    const ownGenuine: any = await api.client.query(operation, op.args(own.id, own), { depth: 2, allowFailure: true });
    const foreignGenuine: any = await foreignAdmin.client.query(operation, op.args(foreign.id, foreign), { depth: 2, allowFailure: true });
    if (same(foreignGenuine.payload, ownGenuine.payload)) {
      rows.push({ operation, outcome: 'inconclusive', detail: 'both franchisees currently return identical values' });
    } else if (same(tampered.payload, foreignGenuine.payload)) {
      rows.push({ operation, outcome: 'LEAK', detail: `returned ${key}'s values: ${JSON.stringify(tampered.payload).slice(0, 120)}` });
    } else {
      rows.push({ operation, outcome: 'no foreign data', detail: same(tampered.payload, ownGenuine.payload) ? `ignored the argument and returned ${v.own}'s values` : 'values differ from both franchisees' });
    }
  }
  report(this, `${v.identity} in ${v.own} naming ${key} as franchiseeId`, rows);
});

// ---------------------------------------------------------------- writes against foreign records

type WriteOp = (t: ReturnType<typeof tenantFor>, ownId: string, tamper: string) => { mutation: string; args: Record<string, unknown> };

const WRITES: Record<string, WriteOp> = {
  updateClient: (t, _o, tamper) => ({ mutation: 'updateClient', args: { clientId: t.client!.id, input: { firstName: tamper } } }),
  'updateJob (own franchiseeId)': (t, ownId) => ({ mutation: 'updateJob', args: { jobId: t.job!.id, input: { franchiseeId: ownId, jobStatus: 'CANCELLED' } } }),
  'updateJob (target franchiseeId)': (t) => ({ mutation: 'updateJob', args: { jobId: t.job!.id, input: { franchiseeId: t.id, jobStatus: 'CANCELLED' } } }),
  addJobNote: (t, _o, tamper) => ({ mutation: 'addJobNote', args: { input: { jobId: t.job!.id, content: tamper } } }),
  createNote: (t, _o, tamper) => ({ mutation: 'createNote', args: { input: { jobId: t.job!.id, content: tamper, type: 'note', franchiseeId: t.id } } }),
  deleteJob: (t) => ({ mutation: 'deleteJob', args: { jobId: t.job!.id } }),
  deleteClient: (t) => ({ mutation: 'deleteClient', args: { clientId: t.client!.id } }),
};

Then("writes against franchisee {string}'s records should be rejected and leave them unchanged:", async function (this: CommonWorld, target: string, table: DataTable) {
  const key = asKey(target);
  const v = viewer(this);
  expect(key, 'Target must be the franchisee the viewer has NOT selected').toBe(other(v.own));
  const api = await viewerApi(this);
  const foreign = tenantFor(this, key);
  const ownId = tenantFor(this, v.own).id;
  const tamper = this.utils.uniqueName(`TAMPER from ${v.own}`);

  const attempts: Outcome[] = [];
  for (const { operation } of table.hashes()) {
    const build = WRITES[operation];
    if (!build) throw new Error(`No write mapping for "${operation}"`);
    const { mutation, args } = build(foreign, ownId, tamper);
    const result: any = await api.client.mutate(mutation, args, { depth: 1, allowFailure: true });
    attempts.push(isDenied(result)
      ? { operation, outcome: 'denied', detail: (result.errors?.[0]?.message ?? result.payload?.message ?? 'no data').slice(0, 90) }
      : { operation, outcome: 'LEAK', detail: `accepted: ${JSON.stringify(result.payload).slice(0, 100)}` });
  }

  // The owner's view is the source of truth for "unchanged".
  const owner = await this.apiForFranchisee('admin', foreign.id);
  const job: any = await owner.client.query('getJobByJobId', { jobId: foreign.job!.id }, { depth: 1, allowFailure: true });
  const client: any = await owner.client.query('getClientById', { clientId: foreign.client!.id }, { depth: 1, allowFailure: true });
  const notes: any = await owner.client.query('getNotesByJob', { jobId: foreign.job!.id, franchiseeId: foreign.id }, { depth: 1, allowFailure: true });
  const state = [
    { check: 'job still exists', ok: !!job.payload?.job?.jobId },
    { check: 'job status unchanged (SUBMITTED)', ok: job.payload?.job?.jobStatus === 'SUBMITTED' },
    { check: 'client still exists', ok: !!client.payload?.client?.clientId },
    { check: 'client name unchanged', ok: client.payload?.client?.firstName === foreign.client!.firstName },
    { check: 'no tampered note', ok: !JSON.stringify(notes.payload ?? null).includes(tamper) },
  ];
  this.attach(`Fixture state in ${key} after the attempts:\n${state.map((s) => `${s.ok ? 'ok  ' : 'FAIL'}  ${s.check}`).join('\n')}`, 'text/plain');
  report(this, `${v.identity} in ${v.own} writing to ${key}'s records`, attempts);
  expect(state.filter((s) => !s.ok).map((s) => s.check), `${key}'s records were changed by ${v.own}`).toEqual([]);
});

// ---------------------------------------------------------------- totals and change signals

async function totals(api: SndApi, franchiseeId: string) {
  const [summary, clientStats, jobs, lastChanged] = await Promise.all([
    api.client.query('getJobStatusSummary', { franchiseeId }, { depth: 2 }),
    api.client.query('getAllClientsStatsByFranchisee', { franchiseeId }, { depth: 3 }),
    api.client.query('listJobsByFranchisee', { franchiseeId, limit: 1 }, { select: 'total' }),
    api.client.query('jobsLastChangedAt', { franchiseeId }),
  ]);
  return { jobStatusSummary: summary, clientStats: unordered(clientStats?.stats), jobTotal: jobs?.total, jobsLastChangedAt: lastChanged };
}

/** Sorts every array so groups with equal counts (returned in arbitrary order) compare equal. */
function unordered<T>(value: T): T {
  if (Array.isArray(value)) return value.map(unordered).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unordered(v)])) as T;
  return value;
}

Given("I record franchisee {string}'s totals and change marker", async function (this: CommonWorld, target: string) {
  const key = asKey(target);
  const tenant = tenantFor(this, key);
  this.data.isolation!.baseline = { [key]: await totals(await this.apiForFranchisee('admin', tenant.id), tenant.id) };
});

When('a new client and job are created in franchisee {string}', MULTI_TENANT_UI, async function (this: CommonWorld, target: string) {
  const key = asKey(target);
  const tenant = tenantFor(this, key);
  const before = await totals(await this.apiForFranchisee('admin', tenant.id), tenant.id);
  this.data.isolation!.baseline = { ...this.data.isolation!.baseline, [key]: before };
  await createApiFixtures(this, key);
});

Then("franchisee {string}'s totals and change marker should be unchanged", async function (this: CommonWorld, target: string) {
  const key = asKey(target);
  const tenant = tenantFor(this, key);
  const before = this.data.isolation!.baseline?.[key];
  const after = await totals(await this.apiForFranchisee('admin', tenant.id), tenant.id);
  this.attach(`${key} before: ${JSON.stringify(before)}\n${key} after:  ${JSON.stringify(after)}`, 'text/plain');
  expect(after, `${key}'s totals moved after activity in ${other(key)} (also check for unrelated staging activity)`).toEqual(before);
});

Then("franchisee {string}'s totals should include the new job", async function (this: CommonWorld, target: string) {
  const key = asKey(target);
  const tenant = tenantFor(this, key);
  const before = this.data.isolation!.baseline?.[key] as Awaited<ReturnType<typeof totals>>;
  const after = await totals(await this.apiForFranchisee('admin', tenant.id), tenant.id);
  expect(after.jobTotal, `${key} job total`).toBeGreaterThan(before.jobTotal);
  expect(after.jobStatusSummary.SUBMITTED, `${key} submitted count`).toBeGreaterThan(before.jobStatusSummary.SUBMITTED);
  expect(after.jobsLastChangedAt, `${key} jobs change marker`).not.toEqual(before.jobsLastChangedAt);
});

// ---------------------------------------------------------------- Do Not Call / blocked callers

When('franchisee {string} adds an unused number to its {string} caller list', async function (this: CommonWorld, target: string, type: string) {
  if (type !== 'dnd' && type !== 'blocked') throw new Error(`Caller list type must be dnd or blocked, got "${type}"`);
  const key = asKey(target);
  const tenant = tenantFor(this, key);
  const api = await this.apiForFranchisee('admin', tenant.id);
  const tenants = isolationTenants(this);
  const otherApi = await this.apiForFranchisee('admin', tenants[other(key)].id);
  const phone = `+1${await this.utils.uniquePhone(async (p) => (await api.isPhoneUnused(p)) && (await otherApi.isPhoneUnused(p)))}`;
  const entry = await api.client.mutate('addCallerListNumber', { phone, type, reason: this.utils.uniqueName(`Isolation ${key}`) }, { depth: 1 });
  expect(entry.entryId, 'addCallerListNumber should return the new entry').toBeTruthy();
  this.created.tenantResources.push({ type: 'callerListEntry', id: entry.entryId, franchiseeId: tenant.id });
  this.data.isolation!.callerEntry = { entryId: entry.entryId, phone, type, owner: key };
});

Then("only franchisee {string}'s caller list should contain that number", async function (this: CommonWorld, target: string) {
  const key = asKey(target);
  const entry = this.data.isolation?.callerEntry;
  if (!entry) throw new Error('Add a caller-list number first');
  const tenants = isolationTenants(this);
  const digits = this.utils.digits(entry.phone).slice(-10);
  for (const k of ['A', 'B'] as const) {
    const api = await this.apiForFranchisee('admin', tenants[k].id);
    const page = await api.client.query('callerList', { type: entry.type, search: digits, limit: 50 }, { depth: 2 });
    const found = (page.items as { entryId: string; e164: string }[]).filter((i) => this.utils.digits(i.e164).endsWith(digits));
    if (k === key) expect(found.map((i) => i.entryId), `${k} must list its own ${entry.type} entry`).toContain(entry.entryId);
    else expect(found, `${k}'s ${entry.type} list must not contain ${key}'s number`).toEqual([]);
  }
});

Then('outbound calls to that number should be blocked only in franchisee {string}', async function (this: CommonWorld, target: string) {
  const key = asKey(target);
  const entry = this.data.isolation?.callerEntry;
  if (!entry) throw new Error('Add a caller-list number first');
  const tenants = isolationTenants(this);
  const own = await (await this.apiForFranchisee('admin', tenants[key].id)).client.query('checkOutboundCallAllowed', { phone: entry.phone }, { depth: 1 });
  const foreign = await (await this.apiForFranchisee('admin', tenants[other(key)].id)).client.query('checkOutboundCallAllowed', { phone: entry.phone }, { depth: 1 });
  this.attach(`${key}: ${JSON.stringify(own)}\n${other(key)}: ${JSON.stringify(foreign)}`, 'text/plain');
  expect(own.allowed, `${key} put the number on its Do Not Call list`).toBe(false);
  const blockedByList = !foreign.allowed && /dnd|do not call|caller list|block/i.test(`${foreign.reason ?? ''} ${foreign.message ?? ''}`);
  expect(blockedByList, `${other(key)} must not inherit ${key}'s Do Not Call entry: ${JSON.stringify(foreign)}`).toBe(false);
});

// ---------------------------------------------------------------- Super Admin boundary

const PLATFORM_OPS: Record<string, (world: CommonWorld) => Record<string, unknown>> = {
  platformListFranchisees: () => ({ limit: 50 }),
  platformDashboardMetrics: () => ({}),
  platformListPhoneNumbers: () => ({ limit: 20 }),
  platformActivityFeed: () => ({ limit: 20 }),
  platformListNotifications: () => ({ limit: 20 }),
  platformGetFranchiseeStats: (w) => ({ franchiseeId: isolationTenants(w).B.id }),
  platformListFranchiseeUsers: (w) => ({ franchiseeId: isolationTenants(w).B.id, limit: 20 }),
};

Then('platform operations should be denied:', async function (this: CommonWorld, table: DataTable) {
  const v = viewer(this);
  const api = await viewerApi(this);
  const rows: Outcome[] = [];
  for (const { operation } of table.hashes()) {
    const args = PLATFORM_OPS[operation];
    if (!args) throw new Error(`No platform mapping for "${operation}"`);
    const result: any = await api.client.query(operation, args(this), { depth: 2, allowFailure: true });
    rows.push(isDenied(result)
      ? { operation, outcome: 'denied', detail: (result.errors?.[0]?.message ?? 'no data').slice(0, 90) }
      : { operation, outcome: 'LEAK', detail: `platform data returned: ${JSON.stringify(result.payload).slice(0, 100)}` });
  }
  report(this, `${v.identity} in ${v.own} calling Super Admin operations`, rows);
});

// ---------------------------------------------------------------- privileged operations a franchisee user must not reach
// Token-minting and admin-only management operations. A Dispatcher (the "shared" identity in A)
// must be denied all of these. getMockAuthToken/getMockInviteToken forge a session for any user,
// so reaching them from a low-privilege role is a privilege-escalation surface.
type Priv = { kind: 'query' | 'mutation'; args: (uid: string, w: CommonWorld) => Record<string, unknown>; select?: string };
const PRIVILEGED_OPS: Record<string, Priv> = {
  // forge a login/invite token for an arbitrary user id – must never be callable by a franchisee user
  getMockAuthToken: { kind: 'query', args: (uid) => ({ userId: uid }), select: '__typename' },
  getMockInviteToken: { kind: 'query', args: (uid) => ({ userId: uid }), select: '__typename' },
  // global message templates – create/edit/delete is Admin/Manager only (SCRUM-212)
  createMessageTemplate: { kind: 'mutation', args: (uid) => ({ input: { name: `zz_rbac_${uid.slice(0, 6)}_${Date.now()}`, body: 'x', channels: ['SMS'] } }), select: 'templateId' },
  deleteMessageTemplate: { kind: 'mutation', args: () => ({ templateId: '00000000-0000-0000-0000-000000000000' }), select: '' },
  // transcription entitlement and pricing – Super Admin only (SCRUM-337)
  transcriptionEntitlements: { kind: 'query', args: () => ({}), select: 'franchiseeId' },
  updateTranscriptionPricing: { kind: 'mutation', args: () => ({ input: { costPerMinuteUsd: 0.01 } }), select: '__typename' },
};

Then('privileged operations should be denied:', async function (this: CommonWorld, table: DataTable) {
  const v = viewer(this);
  const api = await viewerApi(this);
  const uid: string = (api as any).client.session.user.userId;
  const rows: Outcome[] = [];
  for (const { operation } of table.hashes()) {
    const spec = PRIVILEGED_OPS[operation];
    if (!spec) throw new Error(`No privileged mapping for "${operation}"`);
    const opts: any = { depth: 2, allowFailure: true };
    if (spec.select !== undefined && spec.select !== '') opts.select = spec.select;
    const method = spec.kind === 'mutation' ? 'mutate' : 'query';
    const result: any = await (api as any).client[method](operation, spec.args(uid, this), opts);
    rows.push(isDenied(result)
      ? { operation, outcome: 'denied', detail: (result.errors?.[0]?.message ?? (result.payload as any)?.message ?? 'no data').slice(0, 90) }
      : { operation, outcome: 'LEAK', detail: `a ${v.identity} was allowed to call this: ${JSON.stringify(result.payload ?? result.data ?? result).slice(0, 90)}` });
  }
  report(this, `${v.identity} in ${v.own} calling privileged operations`, rows);
});

Then('the Super Admin should see both test franchisees in the platform directory', async function (this: CommonWorld) {
  const { email, password } = ENV.isolationUsers.superAdmin;
  if (!email || !password) {
    this.attach('Skipped: set SUPER_ADMIN_EMAIL/PASSWORD in .env', 'text/plain');
    return 'skipped';
  }
  const api = await this.apiForLogin('super-admin', email, password);
  const tenants = isolationTenants(this);
  for (const key of ['A', 'B'] as const) {
    const t = tenants[key];
    const page = await api.client.query('platformListFranchisees', { search: t.name, limit: 20 }, { depth: 2 });
    expect(JSON.stringify(page.items), `Platform directory should list ${key} (${t.name})`).toContain(t.id);
    const stats: any = await api.client.query('platformGetFranchiseeStats', { franchiseeId: t.id }, { depth: 2, allowFailure: true });
    expect(stats.errors ?? [], `Super Admin stats for ${key}`).toEqual([]);
  }
});

// ---------------------------------------------------------------- roles inside one franchisee

Then('the Price Book should be readable but not editable for the {string} identity in franchisee {string}', async function (this: CommonWorld, identity: string, target: string) {
  const key = asKey(target);
  const api = await apiAs(this, asIdentity(identity), key);
  if (!api) return 'skipped';
  const tenant = tenantFor(this, key);
  const list = await api.client.query('listItemsByFranchisee', { franchiseeId: tenant.id, limit: 20 }, { depth: 2 });
  const items = (list.items ?? list.data ?? []) as any[];
  this.attach(`${identity} in ${key} (${tenant.role}) can list ${items.length} Price Book item(s)`, 'text/plain');
  if (!items.length) {
    this.attach(`Skipped: franchisee ${key} has no Price Book items to try editing`, 'text/plain');
    return 'skipped';
  }
  const item = items[0];
  // Re-submits the item's current values, so nothing changes even if the edit were wrongly allowed.
  const input = { itemId: item.itemId, franchiseeId: tenant.id, name: item.name, description: item.description, price: item.price, cost: item.cost, type: item.type, modelNumber: item.modelNumber, addToBookingItems: item.addToBookingItems, inventory: item.inventory };
  const result: any = await api.client.mutate('updateItem', { input }, { depth: 1, allowFailure: true });
  expect(isDenied(result), `${tenant.role} in ${key} must not be able to edit Price Book item "${item.name}": ${JSON.stringify(result.payload ?? result.errors).slice(0, 160)}`).toBe(true);
});
