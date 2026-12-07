/**
 * Functional API scenarios beyond create/list: editing and deleting clients and jobs, notes,
 * job items, payments, service-area maintenance, subcontractors and caller lists.
 * Every scenario works on the job/client/service area its Background created (cleaned up after).
 */
import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { CommonWorld } from '../support/commonWorld';

type Ctx = {
  jobId?: string;
  clientId?: string;
  client?: { firstName: string; companyName: string };
  noteId?: string;
  noteText?: string;
  jobItem?: { errors: string[]; itemId: string; quantity: number; price: number };
  payment?: { paymentId: string; amount: number; type: string };
  summaryBefore?: Record<string, number>;
  subcontractor?: { userId: string; email: string };
  callerEntry?: { entryId: string; phone: string; type: string };
};

const ctx = (w: CommonWorld): Ctx => ((w.data.functional ??= {}) as Ctx);

/** Job and client IDs of the job created in the Background. */
async function jobRefs(w: CommonWorld) {
  const c = ctx(w);
  if (c.jobId && c.clientId) return { jobId: c.jobId, clientId: c.clientId };
  const api = await w.api();
  const job = await api.jobByNumber(w.data.job!.number!);
  c.jobId = job.jobId;
  c.clientId = job.clientId;
  if (!c.jobId || !c.clientId) throw new Error(`Job #${w.data.job!.number} has no job/client ID`);
  return { jobId: c.jobId!, clientId: c.clientId! };
}

const errorsOf = (r: any): string[] => (r.errors ?? []).map((e: any) => e.message);

// ---------------------------------------------------------------- setup

/**
 * Self-contained alternative to "the test technician is assigned…": creates a subcontractor for this
 * scenario (deactivated afterwards), so no existing user's settings change and TEST_TECHNICIAN is not needed.
 */
Given(
  'a new subcontractor is assigned to the service area with job type {string} and daily capacity {int}',
  async function (this: CommonWorld, jobTypeName: string, capacity: number) {
    const api = await this.api();
    const jobType = (await api.jobTypes()).find((j) => j.name === jobTypeName);
    expect(jobType, `Job type "${jobTypeName}" not found`).toBeTruthy();
    const m = this.builder.teamMember().subcontractor().build();
    await api.createSubcontractor(m);
    const user = await api.userByEmailOrName(m.email);
    expect(user?.userId, `Subcontractor ${m.email} should be listed`).toBeTruthy();
    this.created.userIds.push(user.userId);
    await api.updateMember(user.userId, {
      serviceAreaIds: [this.data.serviceArea!.id],
      jobTypeIds: [jobType!.jobTypeId],
      preferences: { canBeAssignedToJobs: true, dailyJobAssignmentCapacity: capacity },
    });
    this.data.technician = { userId: user.userId, name: m.fullName, email: m.email };
  },
);

// ---------------------------------------------------------------- clients and jobs

When("I change the job's client name and company via the API", async function (this: CommonWorld) {
  const { clientId } = await jobRefs(this);
  const api = await this.api();
  const client = { firstName: this.utils.uniqueName('Renamed'), companyName: this.utils.uniqueName('Company') };
  const r = await api.client.mutate('updateClient', { clientId, input: client }, { depth: 1 });
  expect(r.success, 'updateClient success').toBe(true);
  ctx(this).client = client;
});

Then('reading the client should return the new name and company', async function (this: CommonWorld) {
  const { clientId } = await jobRefs(this);
  const r = await (await this.api()).client.query('getClientById', { clientId }, { select: 'success client { firstName companyName }' });
  expect(r.client).toEqual(ctx(this).client);
});

When('I delete the job via the API', async function (this: CommonWorld) {
  const { jobId } = await jobRefs(this);
  const r: any = await (await this.api()).deleteJob(jobId);
  expect(errorsOf(r), 'deleteJob errors').toEqual([]);
});

Then('the job should no longer be found by ID or number', async function (this: CommonWorld) {
  const { jobId } = await jobRefs(this);
  const api = await this.api();
  const byId: any = await api.client.query('getJobByJobId', { jobId }, { depth: 1, allowFailure: true });
  expect(byId.payload?.job ?? null, 'getJobByJobId after delete').toBeNull();
  const byNumber: any = await api.client.query('getJobByJobNumber', { jobNumber: this.data.job!.number }, { depth: 1, allowFailure: true });
  expect(byNumber.payload?.job?.jobId, 'getJobByJobNumber after delete').not.toBe(jobId);
});

When("I delete the job's client via the API", async function (this: CommonWorld) {
  const { clientId } = await jobRefs(this);
  const r: any = await (await this.api()).deleteClient(clientId);
  expect(errorsOf(r), 'deleteClient errors').toEqual([]);
});

Then('the client should no longer be found', async function (this: CommonWorld) {
  const { clientId } = await jobRefs(this);
  const r: any = await (await this.api()).client.query('getClientById', { clientId }, { depth: 1, allowFailure: true });
  expect(r.payload?.client ?? null, 'getClientById after delete').toBeNull();
});

Given('I record the job status summary', async function (this: CommonWorld) {
  ctx(this).summaryBefore = await (await this.api()).jobStatusSummary();
});

Then('the {string} count in the job status summary should have grown', async function (this: CommonWorld, status: string) {
  const after = await (await this.api()).jobStatusSummary();
  const key = status.toUpperCase().replace(/ /g, '_');
  expect(after[key], `${status} count (other activity on staging can also move it)`).toBeGreaterThan(ctx(this).summaryBefore![key]);
});

Then("global search by the client's name should find the client and the job", async function (this: CommonWorld) {
  const { jobId, clientId } = await jobRefs(this);
  const api = await this.api();
  // Search by the client's unique name: a bare job number also matches phone numbers and ranks poorly.
  const client = this.data.job!.client;
  // New records take a few seconds to become searchable: poll for up to 20 s.
  let r: any;
  const t0 = Date.now();
  do {
    r = await api.client.query('globalSearch', { franchiseeId: api.franchiseeId, search: `${client.firstName} ${client.lastName}`, limitPerBucket: 20 }, { depth: 3 });
    if (JSON.stringify(r.clients).includes(clientId) && JSON.stringify(r.jobs).includes(jobId)) break;
    await new Promise((res) => setTimeout(res, 2000));
  } while (Date.now() - t0 < 20_000);
  this.attach(`Found after ${((Date.now() - t0) / 1000).toFixed(1)} s`, 'text/plain');
  expect(JSON.stringify(r.clients), 'client bucket').toContain(clientId);
  expect(JSON.stringify(r.jobs), 'job bucket').toContain(jobId);
});

// ---------------------------------------------------------------- notes

When('I add the note {string} to the job', async function (this: CommonWorld, text: string) {
  const { jobId } = await jobRefs(this);
  const api = await this.api();
  const content = `${text} ${this.utils.uniqueName('')}`.trim();
  const r = await api.client.mutate('createNote', { input: { jobId, content, type: 'job', franchiseeId: api.franchiseeId } }, { select: 'success message note { noteId content }' });
  expect(r.note?.noteId, 'createNote should return the note').toBeTruthy();
  Object.assign(ctx(this), { noteId: r.note.noteId, noteText: content });
});

When('I add the note {string} to the job with addJobNote', async function (this: CommonWorld, text: string) {
  const { jobId } = await jobRefs(this);
  const content = `${text} ${this.utils.uniqueName('')}`.trim();
  const r: any = await (await this.api()).client.mutate('addJobNote', { input: { jobId, content } }, { depth: 1, allowFailure: true });
  this.attach(`addJobNote → ${JSON.stringify(r.errors ?? r.payload).slice(0, 300)}`, 'text/plain');
  ctx(this).noteText = content;
});

async function jobNotes(w: CommonWorld) {
  const { jobId } = await jobRefs(w);
  const api = await w.api();
  return (await api.client.query('getNotesByJob', { jobId, franchiseeId: api.franchiseeId }, { select: 'noteId content type' })) as { noteId: string; content: string }[];
}

Then("the job's notes should include it", async function (this: CommonWorld) {
  const text = ctx(this).noteText!;
  expect((await jobNotes(this)).map((n) => n.content), 'notes on the job').toContain(text);
});

When('I change the note to {string}', async function (this: CommonWorld, text: string) {
  const api = await this.api();
  const content = `${text} ${this.utils.uniqueName('')}`.trim();
  const r = await api.client.mutate('updateNote', { input: { noteId: ctx(this).noteId, content, franchiseeId: api.franchiseeId } }, { select: 'success note { content }' });
  expect(r.note?.content).toBe(content);
  ctx(this).noteText = content;
});

When('I delete the note', async function (this: CommonWorld) {
  const api = await this.api();
  const r = await api.client.mutate('deleteNote', { noteId: ctx(this).noteId, franchiseeId: api.franchiseeId }, { depth: 1 });
  expect(r.success).toBe(true);
});

Then("the job's notes should not include it", async function (this: CommonWorld) {
  const c = ctx(this);
  const notes = await jobNotes(this);
  expect(notes.map((n) => n.noteId)).not.toContain(c.noteId);
});

// ---------------------------------------------------------------- job items (Price Book)

When('I add {int} of the first Price Book item to the job', async function (this: CommonWorld, quantity: number) {
  const { jobId } = await jobRefs(this);
  const api = await this.api();
  const list = await api.client.query('listItemsByFranchisee', { franchiseeId: api.franchiseeId, limit: 5 }, { depth: 2 });
  const item = (list.items ?? [])[0];
  if (!item) return 'skipped';
  const r: any = await api.client.mutate('createJobItem', { input: { jobId, itemId: item.itemId, quantity, price: item.price, cost: item.cost, description: 'QA-AUTO item', taxable: false } }, { select: 'success message jobItem { jobItemId }', allowFailure: true });
  ctx(this).jobItem = { errors: errorsOf(r), itemId: item.itemId, quantity, price: item.price };
});

async function jobItems(w: CommonWorld) {
  const { jobId } = await jobRefs(w);
  const r = await (await w.api()).client.query('listJobItemsByJobId', { jobId }, { select: 'success jobItems { jobItemId quantity price item { itemId } }' });
  return ((r.jobItems ?? []) as { jobItemId: string; quantity: number; price: number; item?: { itemId: string } }[]).map((i) => ({ ...i, itemId: i.item?.itemId }));
}

Then("the job's items should list it with that quantity and the Price Book price", async function (this: CommonWorld) {
  const want = ctx(this).jobItem!;
  const found = (await jobItems(this)).find((i) => i.itemId === want.itemId);
  expect(found, 'job item listed').toBeTruthy();
  expect({ quantity: found!.quantity, price: found!.price }).toEqual({ quantity: want.quantity, price: want.price });
});

When('I remove that item from the job', async function (this: CommonWorld) {
  const want = ctx(this).jobItem!;
  const found = (await jobItems(this)).find((i) => i.itemId === want.itemId);
  const r = await (await this.api()).client.mutate('deleteJobItem', { jobItemId: found!.jobItemId }, { depth: 1 });
  expect(r.success).toBe(true);
});

Then('the job should have no items', async function (this: CommonWorld) {
  expect(await jobItems(this)).toEqual([]);
});

Then('adding the item should have returned the new job item without errors', async function (this: CommonWorld) {
  expect(ctx(this).jobItem!.errors, 'createJobItem response errors').toEqual([]);
});

// ---------------------------------------------------------------- payments

When('I record a {string} payment of {float} on the job', async function (this: CommonWorld, type: string, amount: number) {
  const { jobId, clientId } = await jobRefs(this);
  const r = await (await this.api()).client.mutate('createPayment', { input: { jobId, clientId, paymentType: type, amount, description: 'QA-AUTO payment' } }, { select: 'success message payment { paymentId amount status paymentType }' });
  expect(r.payment?.paymentId, 'createPayment should return the payment').toBeTruthy();
  const api = await this.api();
  this.created.tenantResources.push({ type: 'payment', id: r.payment.paymentId, franchiseeId: api.franchiseeId });
  ctx(this).payment = { paymentId: r.payment.paymentId, amount, type };
});

async function jobPayments(w: CommonWorld) {
  const { jobId } = await jobRefs(w);
  const r = await (await w.api()).client.query('listPaymentsByJobId', { jobId }, { select: 'success total payments { paymentId amount status paymentType }' });
  return r as { total: number; payments: { paymentId: string; amount: number; status: string; paymentType: string }[] };
}

Then("the job's payments should list it as {string} for {float}", async function (this: CommonWorld, status: string, amount: number) {
  const p = ctx(this).payment!;
  const found = (await jobPayments(this)).payments.find((x) => x.paymentId === p.paymentId);
  expect(found, 'payment listed on the job').toBeTruthy();
  expect({ amount: found!.amount, status: found!.status, type: found!.paymentType }).toEqual({ amount, status, type: p.type });
});

Then("the job's payment stats should total {float} in {int} payment(s)", async function (this: CommonWorld, amount: number, count: number) {
  const { jobId } = await jobRefs(this);
  const api = await this.api();
  const r = await api.client.query('getPaymentStats', { franchiseeId: api.franchiseeId, jobId }, { depth: 2 });
  expect({ total: r.stats.totalAmount, count: r.stats.totalCount }).toEqual({ total: amount, count });
});

When('I change the payment amount to {float}', async function (this: CommonWorld, amount: number) {
  const p = ctx(this).payment!;
  const r = await (await this.api()).client.mutate('updatePayment', { paymentId: p.paymentId, input: { amount } }, { select: 'success payment { amount }' });
  expect(r.payment?.amount).toBe(amount);
});

When('I delete the payment', async function (this: CommonWorld) {
  const r = await (await this.api()).client.mutate('deletePayment', { paymentId: ctx(this).payment!.paymentId }, { depth: 1 });
  expect(r.success).toBe(true);
});

Then('the job should have no payments', async function (this: CommonWorld) {
  expect((await jobPayments(this)).total).toBe(0);
});

// ---------------------------------------------------------------- service areas

When('I rename the service area and disable it via the API', async function (this: CommonWorld) {
  const sa = this.data.serviceArea!;
  const name = `${sa.name} Edited`;
  const r = await (await this.api()).client.mutate('updateServiceArea', { serviceAreaId: sa.id, input: { name, isActive: false } }, { select: 'success serviceArea { name isActive }' });
  expect(r.serviceArea).toEqual({ name, isActive: false });
  sa.name = name;
});

Then('reading the service area by ID should show the new name and that it is disabled', async function (this: CommonWorld) {
  const sa = this.data.serviceArea!;
  const r = await (await this.api()).client.query('getServiceAreaById', { serviceAreaId: sa.id }, { select: 'success serviceArea { name isActive }' });
  expect(r.serviceArea).toEqual({ name: sa.name, isActive: false });
});

Then('searching service areas by ZIP code {string} should return it', async function (this: CommonWorld, zip: string) {
  const api = await this.api();
  const r = await api.client.query('getServiceAreasByPostalCode', { franchiseeId: api.franchiseeId, postalCode: zip }, { select: 'success serviceAreas { serviceAreaId name }' });
  expect((r.serviceAreas ?? []).map((s: any) => s.serviceAreaId)).toContain(this.data.serviceArea!.id);
});

// ---------------------------------------------------------------- subcontractors

When('I add a subcontractor via the API', async function (this: CommonWorld) {
  const api = await this.api();
  const m = this.builder.teamMember().subcontractor().build();
  await api.createSubcontractor(m);
  const user = await api.userByEmailOrName(m.email);
  expect(user?.userId, `Subcontractor ${m.email} should be listed`).toBeTruthy();
  this.created.userIds.push(user.userId);
  ctx(this).subcontractor = { userId: user.userId, email: m.email };
});

Then('the subcontractor should be listed as assignable to jobs', async function (this: CommonWorld) {
  const sub = ctx(this).subcontractor!;
  const assignable = await (await this.api()).users({ search: sub.email, canBeAssignedToJobs: true });
  expect(assignable.map((u) => u.userId)).toContain(sub.userId);
});

When('I set the subcontractor’s daily job capacity to {int} in the service area', async function (this: CommonWorld, capacity: number) {
  const sub = ctx(this).subcontractor!;
  const api = await this.api();
  await api.updateMember(sub.userId, { serviceAreaIds: [this.data.serviceArea!.id], preferences: { canBeAssignedToJobs: true, dailyJobAssignmentCapacity: capacity } });
});

Then('the subcontractor should have daily capacity {int} in that service area', async function (this: CommonWorld, capacity: number) {
  const sub = ctx(this).subcontractor!;
  const user = await (await this.api()).userByEmailOrName(sub.email);
  expect(user.dailyJobAssignmentCapacity).toBe(capacity);
  expect(user.serviceAreaIds).toContain(this.data.serviceArea!.id);
});

When('I deactivate the subcontractor', async function (this: CommonWorld) {
  const r: any = await (await this.api()).updateMember(ctx(this).subcontractor!.userId, { status: 'inactive' });
  expect(r.success).toBe(true);
});

Then('the subcontractor should no longer be assignable to jobs', async function (this: CommonWorld) {
  const sub = ctx(this).subcontractor!;
  const assignable = await (await this.api()).users({ search: sub.email, canBeAssignedToJobs: true });
  const active = assignable.filter((u) => u.userId === sub.userId && !/inactive/i.test(String(u.status ?? u.userStatus ?? '')));
  expect(active, 'inactive subcontractor still offered for jobs').toEqual([]);
});

// ---------------------------------------------------------------- caller lists

When('I add an unused number to the {string} caller list', async function (this: CommonWorld, type: string) {
  const api = await this.api();
  const phone = `+1${await this.utils.uniquePhone((p) => api.isPhoneUnused(p))}`;
  const entry = await api.client.mutate('addCallerListNumber', { phone, type, reason: 'QA-AUTO' }, { depth: 1 });
  expect(entry.entryId).toBeTruthy();
  this.created.tenantResources.push({ type: 'callerListEntry', id: entry.entryId, franchiseeId: api.franchiseeId });
  ctx(this).callerEntry = { entryId: entry.entryId, phone, type };
});

Then('the {string} caller list should {word} that number', async function (this: CommonWorld, type: string, verb: string) {
  const e = ctx(this).callerEntry!;
  const digits = this.utils.digits(e.phone).slice(-10);
  const page = await (await this.api()).client.query('callerList', { type, search: digits, limit: 50 }, { depth: 2 });
  const ids = (page.items as { entryId: string }[]).map((i) => i.entryId);
  if (verb === 'contain') expect(ids).toContain(e.entryId);
  else expect(ids).not.toContain(e.entryId);
});

Then('an outbound call to that number should be {word}', async function (this: CommonWorld, state: string) {
  const r = await (await this.api()).client.query('checkOutboundCallAllowed', { phone: ctx(this).callerEntry!.phone }, { depth: 1 });
  this.attach(JSON.stringify(r), 'text/plain');
  expect(r.allowed, `outbound call should be ${state}`).toBe(state === 'allowed');
});

When('I remove the number from the caller list', async function (this: CommonWorld) {
  const r = await (await this.api()).client.mutate('removeCallerListEntry', { entryId: ctx(this).callerEntry!.entryId });
  expect(r).toBe(true);
});
