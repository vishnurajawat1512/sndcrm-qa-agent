/**
 * Checks added after the 1 Dec 2026 regression to pin down validation and permission rules:
 *  - more Dispatcher permission checks in the API (franchisee details, Price Book, templates,
 *    departments, role permissions);
 *  - API input validation for jobs, service areas and notes, and client numbers not being reused;
 *  - session tokens: a made-up token and a token the API mints for another user are refused.
 * Every edit re-sends current values, so nothing changes even when a call is wrongly allowed;
 * anything created is removed again.
 */
import { Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { ENV } from '../../config/env';
import type { CommonWorld } from '../support/commonWorld';

type Attempt = { ok: boolean; id?: string; text: string };
const h = (w: CommonWorld) => ((w.data as any).hardening ??= {}) as Record<string, any>;

/** Went through = no GraphQL error and success not false. */
function attempt(r: any, id?: string): Attempt {
  const body = r?.payload ?? r;
  const errors: string[] = (r?.errors ?? []).map((e: any) => e.message);
  const ok = !errors.length && body?.success !== false;
  return { ok, id, text: errors.length ? errors.join('; ') : `success: ${body?.success}${body?.message ? `, "${body.message}"` : ''}` };
}

async function dispatcher(w: CommonWorld) {
  const admin = await w.api('admin');
  return { admin, disp: await w.apiForFranchisee('dispatch', admin.franchiseeId) };
}

function expectRefused(w: CommonWorld, what: string, a: Attempt) {
  w.attach(`${what} -> ${a.text}`, 'text/plain');
  expect(a.ok, `${what} should be refused, but the API answered: ${a.text}`).toBe(false);
}

// ---------------------------------------------------------------- Dispatcher permissions

Then("a Dispatcher should not be able to change the franchisee's details", async function (this: CommonWorld) {
  const { admin, disp } = await dispatcher(this);
  const f: any = await admin.client.query('getFranchisee', { franchiseeId: admin.franchiseeId }, { depth: 2 });
  const franchisee = f.franchisee ?? f;
  const r = await disp.client.mutate('updateFranchisee', { franchiseeId: admin.franchiseeId, input: { name: franchisee.name } }, { select: 'success message', allowFailure: true });
  expectRefused(this, `Dispatcher updateFranchisee (name kept "${franchisee.name}")`, attempt(r));
});

Then('a Dispatcher should not be able to edit a Price Book item', async function (this: CommonWorld) {
  const { admin, disp } = await dispatcher(this);
  const list: any = await admin.client.query('listItemsByFranchisee', { franchiseeId: admin.franchiseeId, limit: 5 }, { depth: 2 });
  const it = list.items?.[0];
  if (!it) return 'skipped';
  const input = { itemId: it.itemId, franchiseeId: admin.franchiseeId, name: it.name, description: it.description, price: it.price, cost: it.cost, type: it.type, modelNumber: it.modelNumber, addToBookingItems: it.addToBookingItems };
  const r = await disp.client.mutate('updateItem', { input }, { depth: 1, allowFailure: true });
  expectRefused(this, `Dispatcher updateItem "${it.name}" (current values)`, attempt(r));
});

Then('a Dispatcher should not be able to edit a message template', async function (this: CommonWorld) {
  const { admin, disp } = await dispatcher(this);
  const page: any = await admin.client.query('messageTemplates', { pagination: { limit: 5 } }, { depth: 2 });
  const t = page.items?.[0];
  if (!t) return 'skipped';
  const r = await disp.client.mutate('updateMessageTemplate', { templateId: t.templateId ?? t.id, input: { name: t.name, body: t.body, channels: t.channels } }, { depth: 1, allowFailure: true });
  expectRefused(this, `Dispatcher updateMessageTemplate "${t.name}" (current values)`, attempt(r));
});

Then('a Dispatcher should not be able to create a department', async function (this: CommonWorld) {
  const { admin, disp } = await dispatcher(this);
  const r: any = await disp.client.mutate('createDepartment', { input: { name: `QA-AUTO Dept ${Date.now().toString().slice(-6)}` } }, { depth: 2, allowFailure: true });
  const id = JSON.stringify(r).match(/"departmentId":"([^"]+)"/)?.[1];
  if (id) await admin.client.mutate('deleteDepartment', { departmentId: id }, { depth: 1, allowFailure: true });
  expectRefused(this, 'Dispatcher createDepartment', attempt(r, id));
});

Then("a Dispatcher should not be able to change their own role's permissions", async function (this: CommonWorld) {
  const { admin, disp } = await dispatcher(this);
  const roles: any = await admin.client.query('roles', {}, { depth: 2 });
  const role = (roles.roles ?? roles.items ?? []).find((x: any) => x.name === 'dispatch');
  expect(role, 'the dispatch role').toBeTruthy();
  const before: string[] = (await admin.client.query('rolePermissions', { roleId: role.roleId }, { depth: 2 })).permissions;
  const r = await disp.client.mutate('updateRolePermissions', { roleId: role.roleId, permissions: before }, { depth: 1, allowFailure: true });
  const after: string[] = (await admin.client.query('rolePermissions', { roleId: role.roleId }, { depth: 2 })).permissions;
  expect([...after].sort(), 'the role permissions must not change').toEqual([...before].sort());
  expectRefused(this, `Dispatcher updateRolePermissions on the dispatch role (same ${before.length} permissions)`, attempt(r));
});

// ---------------------------------------------------------------- API input validation

async function jobRefs(w: CommonWorld) {
  const api = await w.api();
  const [jobTypes, sources, users, areas] = await Promise.all([api.jobTypes(), api.jobSources(), api.users({ canBeAssignedToJobs: true }), api.serviceAreas()]);
  return { api, refs: { jobTypeId: jobTypes[0].jobTypeId, jobSourceId: sources[0].jobSourceId, techId: users[0].userId, serviceAreaId: areas[0].serviceAreaId ?? areas[0].id } };
}

When('I try to create a job via the API that ends before it starts', async function (this: CommonWorld) {
  const { api, refs } = await jobRefs(this);
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const job = this.builder.job().with({ client: this.builder.client().with({ phone }).build() }).build();
  const input: any = job.toApiInput(api.franchiseeId, refs);
  input.schedule = { ...input.schedule, startTime: job.end.toISOString(), endTime: job.start.toISOString() };
  const r: any = await api.client.mutate('createJob', { input }, { select: 'success message job { jobId jobNumber clientId }', allowFailure: true });
  const created = (r.payload ?? r)?.job;
  if (created?.jobId) this.created.jobIds.push(created.jobId);
  if (created?.clientId) this.created.clientIds.push(created.clientId);
  else { const c = await api.clientByPhone(phone); if (c) this.created.clientIds.push(c.clientId); }
  h(this).attempt = attempt(r, created?.jobId);
  h(this).what = `createJob with start ${input.schedule.startTime} after end ${input.schedule.endTime}`;
});

When('I try to create a service area via the API with an empty name', async function (this: CommonWorld) {
  const api = await this.api();
  const sa = this.builder.serviceArea().build();
  const r: any = await api.client.mutate('createServiceArea', { input: { ...sa.toApiInput(api.franchiseeId), name: '' } }, { select: 'success message serviceArea { serviceAreaId }', allowFailure: true });
  const id = (r.payload ?? r)?.serviceArea?.serviceAreaId;
  if (id) this.created.serviceAreaIds.push(id);
  h(this).attempt = attempt(r, id);
  h(this).what = 'createServiceArea with an empty name';
});

When('I try to add an empty note to that job via the API', async function (this: CommonWorld) {
  const api = await this.api();
  const jobId = (this.data as any).validation?.jobId;
  expect(jobId, 'a job from "a job exists for a new client via the API"').toBeTruthy();
  const r: any = await api.client.mutate('createNote', { input: { jobId, content: '   ', type: 'job', franchiseeId: api.franchiseeId } }, { select: 'success message note { noteId }', allowFailure: true });
  const id = (r.payload ?? r)?.note?.noteId;
  if (id) await api.client.mutate('deleteNote', { noteId: id, franchiseeId: api.franchiseeId }, { depth: 1, allowFailure: true });
  h(this).attempt = attempt(r, id);
  h(this).what = 'createNote with only spaces';
});

Then(/^the (job|service area|note) should be rejected$/, async function (this: CommonWorld, _kind: string) {
  const a: Attempt = h(this).attempt;
  this.attach(`${h(this).what} -> ${a.text}${a.id ? ` (created ${a.id}, removed again)` : ''}`, 'text/plain');
  expect(a.ok && !!a.id, `${h(this).what} was accepted: ${a.text}`).toBe(false);
});

When("I create a client via the API, note its client number and delete the client", async function (this: CommonWorld) {
  const api = await this.api();
  const areas = await api.serviceAreas();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const r: any = await api.createClient(this.builder.client().with({ phone }).build(), areas[0].serviceAreaId ?? areas[0].id);
  const c = r.client;
  expect(c?.clientNumber, 'client number of the first client').toBeTruthy();
  const del: any = await api.deleteClient(c.clientId);
  expect((del.payload ?? del)?.success ?? !del.errors?.length, 'deleteClient').toBeTruthy();
  h(this).deleted = { number: c.clientNumber, id: c.clientId };
});

When('I create another client via the API', async function (this: CommonWorld) {
  const api = await this.api();
  const areas = await api.serviceAreas();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const r: any = await api.createClient(this.builder.client().with({ phone }).build(), areas[0].serviceAreaId ?? areas[0].id);
  this.created.clientIds.push(r.client.clientId);
  h(this).next = { number: r.client.clientNumber, id: r.client.clientId };
});

Then("the new client should not be given the deleted client's number", async function (this: CommonWorld) {
  const { deleted, next } = h(this);
  this.attach(`Deleted client had #${deleted.number}; the next client got #${next.number}`, 'text/plain');
  expect(next.number, `client number #${deleted.number} was given again to a different client`).not.toBe(deleted.number);
  expect(next.number, 'client numbers should keep increasing').toBeGreaterThan(deleted.number);
});

// ---------------------------------------------------------------- session tokens

async function readJobTypes(token: string, franchiseeId: string) {
  const res = await fetch(`${ENV.apiUrl}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-franchisee-id': franchiseeId },
    body: JSON.stringify({ query: `query { listJobTypesByFranchisee(franchiseeId: "${franchiseeId}") { __typename } }` }),
  });
  const body: any = await res.json().catch(() => ({}));
  const err = body?.errors?.[0]?.message ?? '';
  return { works: res.status === 200 && !!body?.data?.listJobTypesByFranchisee && !err, text: `HTTP ${res.status}${err ? ` – ${err}` : ''}` };
}

Then('the API should refuse a made-up session token', async function (this: CommonWorld) {
  const admin = await this.api('admin');
  const fake = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', Buffer.from(JSON.stringify({ userId: 'nobody', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'invalidsignature'].join('.');
  const r = await readJobTypes(fake, admin.franchiseeId);
  this.attach(`Made-up token -> ${r.text}`, 'text/plain');
  expect(r.works, 'a made-up token was accepted').toBe(false);
});

Then('a token the API issues for another user should not work as that user\'s session', async function (this: CommonWorld) {
  const { admin, disp } = await dispatcher(this);
  const adminUserId = (admin.client as any).session.user.userId;
  const r: any = await disp.client.query('getMockAuthToken', { userId: adminUserId }, { select: 'success newToken', allowFailure: true });
  const token = (r.payload ?? r)?.newToken;
  if (!token) { this.attach(`getMockAuthToken refused for a Dispatcher: ${attempt(r).text}`, 'text/plain'); return; }
  const used = await readJobTypes(token, admin.franchiseeId);
  this.attach(`A Dispatcher obtained a token for the admin user; using it -> ${used.text}`, 'text/plain');
  expect(used.works, "a token obtained by a Dispatcher for the admin works as the admin's session").toBe(false);
});
