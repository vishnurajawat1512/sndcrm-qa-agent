import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { credentials, type Role } from '../../config/env';
import { ApiClient } from '../api/apiClient';
import { statusValue, type JobStatus } from '../api/sndApi';
import type { CommonWorld } from '../support/commonWorld';

const CONTRACT_TYPES = [
  'ServiceAreaInput', 'CreateClientInput', 'CreateJobInput', 'UpdateJobInput', 'InviteUser', 'UpdateUserInput',
  'JobStatus', 'Client', 'Job', 'ServiceArea', 'CreateCommissionSettingsInput',
];

// ---------- auth ----------
When('I call the login API as {string}', async function (this: CommonWorld, role: Role) {
  const { email, password } = credentials(role);
  this.data.apiResponse = await ApiClient.rawLogin(email, password);
});

When('I call the login API as {string} with password {string}', async function (this: CommonWorld, role: Role, password: string) {
  this.data.apiResponse = await ApiClient.rawLogin(credentials(role).email, password);
});

Then('the API response status should be {int}', async function (this: CommonWorld, status: number) {
  expect(this.data.apiResponse!.status, JSON.stringify(this.data.apiResponse!.body).slice(0, 300)).toBe(status);
});

Then('the API response status should be a client error', async function (this: CommonWorld) {
  expect(this.data.apiResponse!.status).toBeGreaterThanOrEqual(400);
  expect(this.data.apiResponse!.status).toBeLessThan(500);
});

Then('the response should contain an access token and franchisee id', async function (this: CommonWorld) {
  const b = this.data.apiResponse!.body;
  expect(b.accessToken).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
  expect(b.franchiseeId).toMatch(/^[0-9a-f-]{36}$/);
  expect(b.user.email).toBeTruthy();
});

Then('the response should not contain an access token', async function (this: CommonWorld) {
  expect(this.data.apiResponse!.body?.accessToken).toBeUndefined();
});

Then('the API should respond within {int} ms', async function (this: CommonWorld, ms: number) {
  expect(this.data.apiResponse!.ms).toBeLessThan(ms);
});

Given('I have an API session as {string}', async function (this: CommonWorld, role: Role) {
  await this.api(role);
});

When('I request the current user', async function (this: CommonWorld) {
  const api = await this.api();
  this.data.apiResponse = await api.client.rest('GET', '/api/auth/me');
});

Then('the current user should have the permission {string}', async function (this: CommonWorld, perm: string) {
  const body = this.data.apiResponse!.body;
  expect(body.user?.permissions ?? body.permissions).toContain(perm);
});

// ---------- contract ----------
Then('the GraphQL contract should match the baseline', async function (this: CommonWorld) {
  const api = await this.api();
  const schema = await api.client.loadSchema(true);
  const current = schema.contract(CONTRACT_TYPES);
  const baseline = this.baselines.readJson<Record<string, string[]>>('graphql', 'contract');
  if (!baseline) {
    this.baselines.writeJson('graphql', 'contract', current);
    this.attach('Contract baseline created', 'text/plain');
    return;
  }
  const drift: string[] = [];
  for (const [type, fields] of Object.entries(baseline)) {
    const now = current[type] ?? [];
    for (const f of fields) if (!now.includes(f)) drift.push(`${type}: removed/changed ${f}`);
    for (const f of now) if (!fields.includes(f)) drift.push(`${type}: added ${f}`);
  }
  this.attach(drift.join('\n') || 'no drift', 'text/plain');
  expect(drift.filter((d) => d.includes('removed'))).toEqual([]);
});

Then('the GraphQL operations {string} should exist', async function (this: CommonWorld, list: string) {
  const schema = await (await this.api()).client.loadSchema();
  for (const op of list.split(',').map((s) => s.trim())) {
    const kind = /^(create|update|delete|invite|add|remove|set)/.test(op) ? 'mutation' : 'query';
    expect(() => schema.field(kind, op), op).not.toThrow();
  }
});

// ---------- read endpoints ----------
When('I list {string} via the API', async function (this: CommonWorld, what: string) {
  const api = await this.api();
  const t0 = Date.now();
  const lists: Record<string, () => Promise<unknown[]>> = {
    'service areas': () => api.serviceAreas(),
    clients: () => api.clients(),
    jobs: async () => (await api.jobs()).jobs,
    'job types': () => api.jobTypes(),
    'job sources': () => api.jobSources(),
    'team members': () => api.users(),
  };
  const items = await lists[what]();
  this.data.apiResponse = { status: 200, body: items, ms: Date.now() - t0 };
});

Then('every item should have the fields {string}', async function (this: CommonWorld, fields: string) {
  const items = this.data.apiResponse!.body as any[];
  expect(items.length).toBeGreaterThan(0);
  for (const item of items) for (const f of fields.split(',').map((s) => s.trim())) expect(item, `${f} missing in ${JSON.stringify(item).slice(0, 200)}`).toHaveProperty(f);
});

Then('reading {string} should not return null for non-nullable fields', async function (this: CommonWorld, what: string) {
  const api = await this.api();
  const ops: Record<string, [string, Record<string, unknown>]> = {
    'service areas': ['getServiceAreasByFranchiseeId', { franchiseeId: api.franchiseeId, limit: 100 }],
    clients: ['listClientsByFranchisee', { franchiseeId: api.franchiseeId, limit: 100 }],
    jobs: ['listJobsByFranchisee', { franchiseeId: api.franchiseeId, limit: 50 }],
    'team members': ['getFranchiseeUsers', { franchiseeId: api.franchiseeId, limit: 100 }],
  };
  const [op, args] = ops[what];
  const r: any = await api.client.query(op, args, { depth: 2, strict: true, allowFailure: true });
  // Each entry names the offending record path, e.g. "jobs.3.tech.username" – not a record count.
  const violations = (r.errors ?? [])
    .filter((e: any) => /Cannot return null/.test(e.message))
    .map((e: any) => `${(e.path ?? []).slice(1).join('.')}: ${e.message}`);
  expect(violations, `${op} contract violations (records with null in non-null fields)`).toEqual([]);
});

// ---------- entity lifecycle via API ----------
When('I create a service area via the API', async function (this: CommonWorld) {
  const api = await this.api();
  const sa = this.builder.serviceArea().build();
  const created = await api.createServiceArea(sa);
  this.created.serviceAreaIds.push(created.serviceAreaId);
  this.data.serviceArea = Object.assign(sa, { id: created.serviceAreaId });
});

Then('the service area should be returned by name with timezone {string}', async function (this: CommonWorld, tz: string) {
  const sa = await (await this.api()).serviceAreaByName(this.data.serviceArea!.name);
  expect(sa?.serviceAreaId).toBe(this.data.serviceArea!.id);
  expect(sa.timezone).toBe(tz);
});

When('I create a client via the API with a unique mobile number', async function (this: CommonWorld) {
  const api = await this.api();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const c = this.builder.client().with({ phone }).build();
  const r = await api.createClient(c, this.data.serviceArea!.id!);
  this.created.clientIds.push(r.client.clientId);
  this.data.client = Object.assign(c, { id: r.client.clientId });
});

When('I create another client via the API with the same mobile number', async function (this: CommonWorld) {
  const api = await this.api();
  const dup = this.builder.client().with({ phone: this.data.client!.phone }).build();
  const r: any = await api.createClient(dup, this.data.serviceArea!.id!, { allowFailure: true });
  if (r.payload?.client?.clientId) this.created.clientIds.push(r.payload.client.clientId);
  this.data.apiResponse = { status: r.status, body: r, ms: r.ms };
});

When('I create a client via the API without a mobile number', async function (this: CommonWorld) {
  const api = await this.api();
  const c = this.builder.client().with({ phone: '' }).build();
  const r: any = await api.createClient(c, this.data.serviceArea!.id!, { allowFailure: true });
  if (r.payload?.client?.clientId) this.created.clientIds.push(r.payload.client.clientId);
  this.data.apiResponse = { status: r.status, body: r, ms: r.ms };
});

Then('the API should reject the request', async function (this: CommonWorld) {
  const r = this.data.apiResponse!.body;
  const rejected = (r.errors?.length ?? 0) > 0 || r.payload?.success === false || r.status >= 400;
  expect(rejected, `expected rejection, got ${JSON.stringify(r.payload ?? r.body).slice(0, 300)}`).toBe(true);
});

When('I create a job via the API for that client', async function (this: CommonWorld) {
  const api = await this.api();
  const [jobTypes, sources, techs] = await Promise.all([api.jobTypes(), api.jobSources(), api.users({ canBeAssignedToJobs: true })]);
  const job = this.builder.job().with({ client: this.data.client! }).build();
  const created = await api.createJob(job, {
    clientId: this.data.client!.id,
    jobTypeId: jobTypes[0].jobTypeId,
    jobSourceId: sources[0].jobSourceId,
    techId: techs[0].userId,
    serviceAreaId: this.data.serviceArea!.id,
  });
  this.created.jobIds.push(created.jobId);
  this.data.job = Object.assign(job, { id: created.jobId, number: created.jobNumber });
});

Then('the job should have a unique job number and status {string}', async function (this: CommonWorld, status: string) {
  const api = await this.api();
  const job = await api.jobByNumber(this.data.job!.number!);
  expect(job.jobId).toBe(this.data.job!.id);
  expect(job.jobStatus).toBe(statusValue(status));
  const { jobs } = await api.jobs({ search: String(this.data.job!.number) });
  expect(jobs.filter((j) => j.jobNumber === this.data.job!.number)).toHaveLength(1);
});

When('I move the job via the API through {string}', async function (this: CommonWorld, list: string) {
  const api = await this.api();
  for (const label of list.split(',').map((s) => s.trim())) {
    const updated = await api.setJobStatus(this.data.job!.id!, statusValue(label) as JobStatus);
    expect(updated.jobStatus).toBe(statusValue(label));
  }
});

Then('the job should be listed under status {string}', async function (this: CommonWorld, status: string) {
  const { jobs } = await (await this.api()).jobs({ jobStatus: statusValue(status), search: String(this.data.job!.number) });
  expect(jobs.map((j) => j.jobNumber)).toContain(this.data.job!.number);
});
