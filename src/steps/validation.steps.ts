/**
 * Form validation, session and access checks added after the Nov 2026 bug sweep:
 *  - required pick-lists the browser cannot enforce (the gap behind SCRUM-444) on Book Job and Create Client;
 *  - required fields of the Settings catalogue dialogs (Job Types, Job Sources, Price Book);
 *  - logging out ends the session; pages an admin-only role guard keeps from a Dispatcher;
 *  - client and payment input validation in the API, and script-like text shown as plain text.
 */
import { Given, Then, When } from '@cucumber/cucumber';
import { expect, type Request } from '@playwright/test';
import { ENV } from '../../config/env';
import { TIMEOUT, URL_PATTERN } from '../support/constants';
import type { CommonWorld } from '../support/commonWorld';

type Tech = { name: string; userId: string };
const techOf = (w: CommonWorld, label: string): Tech => {
  const t = (w.data.scheduling as { techs?: Record<string, Tech> } | undefined)?.techs?.[label];
  if (!t) throw new Error(`Technician "${label}" was not set up in this scenario`);
  return t;
};
const v = (w: CommonWorld) => ((w.data.validation ??= { mutations: [] as string[] }) as { mutations: string[]; token?: string; tokenBefore?: string; clientIds?: string[]; payment?: any; jobId?: string; clientId?: string });
const dashboardUrl = (w: CommonWorld, route: string) => `${ENV.baseUrl}/${w.franchiseeId}/dashboard${route.startsWith('/') ? route : `/${route}`}`;

/** Records the name of every GraphQL mutation the page sends from now on. */
function recordMutations(w: CommonWorld) {
  const list = v(w).mutations;
  if ((w.data as any).__mutationsHooked) return list;
  (w.data as any).__mutationsHooked = true;
  w.page.on('request', (r: Request) => {
    if (r.method() !== 'POST' || !/graphql/.test(r.url())) return;
    const m = (r.postData() ?? '').match(/mutation\s+(\w+)/);
    if (m) list.push(m[1]);
  });
  return list;
}

/** Clears a filled pick-list such as Service Location (its × button), if it has a value. */
async function clearPickList(w: CommonWorld, placeholder: RegExp) {
  const input = w.page.getByPlaceholder(placeholder).first();
  const box = input.locator('xpath=ancestor::*[.//button][1]');
  for (let i = 0; i < 3 && (await input.inputValue().catch(() => '')); i++) {
    const clear = box.getByRole('button').last();
    await clear.click().catch(() => undefined);
    await w.page.waitForTimeout(500);
  }
  return input.inputValue().catch(() => '');
}

// ---------------------------------------------------------------- Book Job: required pick-lists

When('I fill the rest of the job form for technician {string} leaving {string} empty', async function (this: CommonWorld, label: string, field: string) {
  const form = this.pages.jobForm;
  const t = techOf(this, label);
  recordMutations(this);
  const api = await this.api();
  const source = (await api.jobSources())[0].name;
  if (field !== 'Job Type') await form.chooseJobType('Locksmith');
  if (field !== 'Job Source') await form.chooseJobSource(source);
  await form.setStart(this.utils.futureSlot(1, 10));
  if (field === 'Service Location') {
    const left = await clearPickList(this, /filter service areas|service location/i);
    expect(left, 'Service Location should be empty for this check').toBe('');
  } else {
    await form.chooseServiceLocation(this.data.serviceArea!.name);
  }
  if (field !== 'Job Type' && field !== 'Assign Team Member') await form.chooseTeamMember(new RegExp(`^${t.name}`)).catch(async (e) => {
    // Without a service location the list may not offer the technician; that alone keeps the job unsaved.
    if (field !== 'Service Location') throw e;
    this.attach(`Technician not offered without a service location: ${String(e).split('\n')[0]}`, 'text/plain');
  });
});

/** Validation copy visible on the page (inline errors, toasts, browser bubbles are not in the DOM). */
async function visibleValidation(w: CommonWorld) {
  const texts = await w.page.locator('main p, main span, [data-sonner-toast]').allInnerTexts();
  const shown = [...new Set(texts.map((t) => t.trim().replace(/\s+/g, ' ')).filter((t) => t.length < 100 && /required|please|must|select a|assign a|invalid/i.test(t)))];
  // Fields the browser itself refuses (shown as a native bubble, not in the DOM).
  const invalid = await w.page.locator('main input, main textarea, main select').evaluateAll((els) =>
    els.filter((e) => !(e as HTMLInputElement).checkValidity()).map((e) => e.getAttribute('name') || e.getAttribute('placeholder') || e.tagName.toLowerCase()),
  );
  return [...shown, ...invalid.map((n) => `browser: ${n} is empty/invalid`)];
}

Then('no job should have been saved for the new client', async function (this: CommonWorld) {
  await this.pages.jobForm.expectNotCreated();
  this.attach(`Validation shown: ${(await visibleValidation(this)).join(' | ') || 'none (browser field check)'}`, 'text/plain');
  const api = await this.api();
  const client = await api.clientByPhone(this.data.job!.client.phone);
  if (client?.clientId) {
    this.created.clientIds.push(client.clientId);
    const jobs = await api.client.query('listJobsByClientId', { clientId: client.clientId, limit: 5 }, { select: 'jobs { jobId jobNumber }', allowFailure: true });
    const list = ((jobs as any).payload ?? jobs)?.jobs ?? [];
    for (const j of list) this.created.jobIds.push(j.jobId);
    expect(list.map((j: any) => `#${j.jobNumber}`), 'jobs saved although a required field was empty').toEqual([]);
  }
  this.attach(`Mutations sent: ${v(this).mutations.join(', ') || 'none'}`, 'text/plain');
});

// ---------------------------------------------------------------- Create Client: required pick-lists

When('I fill a new client with address and service location but no Ad Source', async function (this: CommonWorld) {
  const api = await this.api();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  this.data.client = this.builder.client().with({ phone }).build();
  recordMutations(this);
  const form = this.pages.clientForm;
  await form.fillContact(this.data.client);
  await form.fillAddress(this.data.client);
  if (!(await this.page.getByPlaceholder(/Search and select service location/).first().inputValue().catch(() => ''))) await form.chooseServiceLocation(this.data.serviceArea!.name);
});

When('I fill a new client with an Ad Source and address but no service location', async function (this: CommonWorld) {
  const api = await this.api();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  this.data.client = this.builder.client().with({ phone }).build();
  recordMutations(this);
  const form = this.pages.clientForm;
  await form.fillContact(this.data.client);
  await form.chooseAdSource();
  await form.fillAddress(this.data.client);
  const left = await clearPickList(this, /Search and select service location/);
  expect(left, 'Service Location should be empty for this check').toBe('');
});

Then('the client should not be saved', async function (this: CommonWorld) {
  await this.page.waitForTimeout(2000);
  await this.pages.clientForm.expectNotSaved();
  this.attach(`Validation shown: ${(await visibleValidation(this)).join(' | ') || 'none (browser field check)'}`, 'text/plain');
  const saved = await (await this.api()).clientByPhone(this.data.client!.phone);
  if (saved?.clientId) this.created.clientIds.push(saved.clientId);
  this.attach(`Mutations sent: ${v(this).mutations.join(', ') || 'none'}`, 'text/plain');
  expect(saved?.clientId, 'client saved although a required field was empty').toBeFalsy();
});

Then('the form should tell the user {string}', async function (this: CommonWorld, message: string) {
  const shown = await visibleValidation(this);
  this.attach(`Validation shown: ${shown.join(' | ') || 'none'}`, 'text/plain');
  expect(shown, `a readable "${message}" message`).toContain(message);
});

When('I choose the Ad Source {string} on the client form', async function (this: CommonWorld, source: string) {
  await this.pages.clientForm.chooseAdSource(source);
  await this.page.waitForTimeout(500);
});

Then('the Ad Source field should show {string}', async function (this: CommonWorld, source: string) {
  const field = await this.pages.clientForm.$(this.pages.clientForm.el.adSourceSelect);
  const text = (await field.innerText()).trim();
  this.attach(`Ad Source field text: "${text}"`, 'text/plain');
  expect(text, 'text shown in the Ad Source field after choosing it').toBe(source);
});

// ---------------------------------------------------------------- Settings catalogue dialogs

When('I open the {string} dialog at {string}', async function (this: CommonWorld, button: string, route: string) {
  recordMutations(this);
  await this.page.goto(dashboardUrl(this, route), { waitUntil: 'domcontentloaded' });
  await this.page.getByRole('button', { name: button, exact: true }).click({ timeout: TIMEOUT.network });
  await expect(this.page.getByRole('dialog').last()).toBeVisible({ timeout: TIMEOUT.visible });
});

When('I save the dialog without filling it', async function (this: CommonWorld) {
  await this.page.getByRole('dialog').last().getByRole('button', { name: 'Save', exact: true }).click();
  await this.page.waitForTimeout(1200);
});

Then('the dialog should stay open and show {string}', async function (this: CommonWorld, messages: string) {
  const dialog = this.page.getByRole('dialog').last();
  await expect(dialog).toBeVisible();
  for (const m of messages.split(',').map((s) => s.trim())) await expect(dialog.getByText(m, { exact: true }), m).toBeVisible();
});

Then('no {string} request should have been sent', async function (this: CommonWorld, mutation: string) {
  const sent = v(this).mutations;
  this.attach(`Mutations sent: ${sent.join(', ') || 'none'}`, 'text/plain');
  expect(sent.filter((m) => m === mutation)).toEqual([]);
});

// ---------------------------------------------------------------- session

When('I log out from the profile menu', async function (this: CommonWorld) {
  this.franchiseeId ||= this.pages.shell.franchiseeFromUrl();
  v(this).token = await this.page.evaluate(() => localStorage.getItem('access_token') ?? JSON.parse(localStorage.getItem('auth_tokens') ?? '{}').accessToken ?? null);
  if (v(this).token) { const b = await tokenWorks(this, v(this).token!); v(this).tokenBefore = `${b.ok ? 'works' : 'REJECTED'} (${b.detail})`; }
  await this.page.getByRole('button', { name: /^[A-Z]{1,2}$/ }).last().click();
  await this.page.getByText('Logout', { exact: true }).click({ timeout: TIMEOUT.visible });
  await this.page.waitForURL(URL_PATTERN.login, { timeout: TIMEOUT.redirect });
});

Then('I should be on the login page', async function (this: CommonWorld) {
  await expect(this.page).toHaveURL(URL_PATTERN.login);
  await expect(this.page.getByRole('button', { name: /sign in|log in|login/i }).first()).toBeVisible();
});

When('I open the {string} route directly', async function (this: CommonWorld, route: string) {
  await this.page.goto(dashboardUrl(this, route), { waitUntil: 'domcontentloaded' });
  await this.page.waitForURL(URL_PATTERN.dashboardOrLogin, { timeout: TIMEOUT.redirect }).catch(() => undefined);
  await this.page.waitForTimeout(1500);
});

Then('I should be asked to log in again', async function (this: CommonWorld) {
  await expect(this.page).toHaveURL(URL_PATTERN.login, { timeout: TIMEOUT.redirect });
});

// A GraphQL read the Dispatcher is allowed to make; a revoked token gets "Authentication required".
async function tokenWorks(w: CommonWorld, token: string): Promise<{ ok: boolean; detail: string }> {
  const fid = w.franchiseeId!;
  const res = await fetch(`${ENV.apiUrl}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-franchisee-id': fid },
    body: JSON.stringify({ query: `query { listJobTypesByFranchisee(franchiseeId: "${fid}") { __typename } }` }),
  });
  const body: any = await res.json().catch(() => ({}));
  const err: string = body?.errors?.[0]?.message ?? '';
  return { ok: res.status === 200 && !!body?.data?.listJobTypesByFranchisee && !err, detail: `HTTP ${res.status}${err ? ` – ${err}` : ''}` };
}

Then('the API should no longer accept the token from before logging out', async function (this: CommonWorld) {
  const token = v(this).token;
  expect(token, 'access token captured before logging out').toBeTruthy();
  const after = await tokenWorks(this, token!);
  this.attach(`Token before logout: ${v(this).tokenBefore}\nSame token after logout: ${after.detail}`, 'text/plain');
  expect(v(this).tokenBefore, 'the token should have worked before logging out').toMatch(/^works/);
  expect(after.ok, 'a logged-out token should be rejected by the API').toBe(false);
});

// ---------------------------------------------------------------- access by role

Then('the {string} route should show Access Denied', async function (this: CommonWorld, route: string) {
  await this.page.goto(dashboardUrl(this, route), { waitUntil: 'domcontentloaded' });
  await expect(this.page.getByText('Access Denied', { exact: true })).toBeVisible({ timeout: TIMEOUT.network });
});

Then('the {string} route should open without Access Denied', async function (this: CommonWorld, route: string) {
  await this.page.goto(dashboardUrl(this, route), { waitUntil: 'domcontentloaded' });
  await this.page.waitForLoadState('networkidle', { timeout: TIMEOUT.network }).catch(() => undefined);
  await expect(this.page).toHaveURL(new RegExp(route.replace(/[/?]/g, (c) => `\\${c}`)));
  await expect(this.page.getByText('Access Denied', { exact: true })).toHaveCount(0);
});

// ---------------------------------------------------------------- input validation (API)

When('I try to create a client via the API with {string} set to {string}', async function (this: CommonWorld, field: string, value: string) {
  const api = await this.api();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const c: any = this.builder.client().with({ phone }).build();
  const decoded = value.replace(/\\s/g, ' ').replace(/^<empty>$/, '').replace(/^<(\d+) x (\w)>$/, (_, n, ch) => ch.repeat(Number(n)));
  c[field] = decoded;
  const sa = (await api.serviceAreas())[0];
  const r: any = await api.createClient(c, sa.serviceAreaId ?? sa.id, { allowFailure: true });
  const p = r.payload ?? r;
  const id = p?.client?.clientId;
  if (id) this.created.clientIds.push(id);
  (this.data as any).clientAttempt = { id, errors: (r.errors ?? []).map((e: any) => e.message), message: p?.message, value: decoded };
});

Then('the client should be rejected', async function (this: CommonWorld) {
  const a = (this.data as any).clientAttempt;
  this.attach(JSON.stringify(a, null, 2), 'application/json');
  expect(a.id, `client created with ${JSON.stringify(a.value).slice(0, 60)}`).toBeFalsy();
});

Then('the client should be saved with the name exactly as entered', async function (this: CommonWorld) {
  const a = (this.data as any).clientAttempt;
  expect(a.id, `client not created: ${a.errors.join('; ') || a.message}`).toBeTruthy();
  const r: any = await (await this.api()).client.query('getClientById', { clientId: a.id }, { select: 'client { firstName }' });
  expect(((r.payload ?? r).client ?? r.client).firstName).toBe(a.value);
  this.data.existingClient = { firstName: a.value } as any;
});

Then('the client name should be shown as plain text in the Clients list, the client page and global search', async function (this: CommonWorld) {
  const name = (this.data as any).clientAttempt.value as string;
  const dialogs: string[] = [];
  this.page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss().catch(() => undefined); });
  const lastName = await (async () => {
    const r: any = await (await this.api()).client.query('getClientById', { clientId: (this.data as any).clientAttempt.id }, { select: 'client { lastName }' });
    return ((r.payload ?? r).client ?? r.client).lastName as string;
  })();
  await this.pages.clients.open();
  await this.page.getByPlaceholder(/^Search/).first().fill(lastName);
  await expect(this.page.getByText(name, { exact: false }).first()).toBeVisible({ timeout: TIMEOUT.network });
  expect(await this.page.locator('img[src="x"]').count(), 'markup from the name rendered as HTML in the list').toBe(0);
  await this.page.getByText(lastName).first().click();
  await expect(this.page.getByText(name, { exact: false }).first()).toBeVisible({ timeout: TIMEOUT.network });
  expect(await this.page.locator('img[src="x"]').count(), 'markup rendered as HTML on the client page').toBe(0);
  const results = await this.pages.shell.globalSearchAllowingNone(lastName);
  this.attach(`Global search results: ${results.join(' | ')}`, 'text/plain');
  expect(await this.page.locator('img[src="x"]').count(), 'markup rendered as HTML in global search').toBe(0);
  expect(dialogs, 'script from the client name ran in the browser').toEqual([]);
});

Given('a job exists for a new client via the API', async function (this: CommonWorld) {
  const api = await this.api();
  const [jobTypes, sources, users, areas] = await Promise.all([api.jobTypes(), api.jobSources(), api.users({ canBeAssignedToJobs: true }), api.serviceAreas()]);
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const job = this.builder.job().with({ client: this.builder.client().with({ phone }).build() }).build();
  const created = await api.createJob(job, { jobTypeId: jobTypes[0].jobTypeId, jobSourceId: sources[0].jobSourceId, techId: users[0].userId, serviceAreaId: areas[0].serviceAreaId ?? areas[0].id });
  this.created.jobIds.push(created.jobId);
  const full: any = await api.client.query('getJobByJobId', { jobId: created.jobId }, { select: 'job { clientId }' });
  const clientId = ((full.payload ?? full).job ?? full.job).clientId;
  if (clientId) this.created.clientIds.push(clientId);
  Object.assign(v(this), { jobId: created.jobId, clientId });
});

When('I record a cash payment of {float} on that job via the API', async function (this: CommonWorld, amount: number) {
  const api = await this.api();
  const r: any = await api.client.mutate('createPayment', { input: { jobId: v(this).jobId, clientId: v(this).clientId, paymentType: 'cash', amount, description: 'QA-AUTO validation' } }, { select: 'success message payment { paymentId amount }', allowFailure: true });
  const p = r.payload ?? r;
  if (p?.payment?.paymentId) this.created.tenantResources.push({ type: 'payment', id: p.payment.paymentId, franchiseeId: api.franchiseeId });
  v(this).payment = { id: p?.payment?.paymentId, stored: p?.payment?.amount, errors: [...(r.errors ?? []).map((e: any) => e.message), ...(p?.success === false && p?.message ? [p.message] : [])] };
});

Then('the payment should be rejected with {string}', async function (this: CommonWorld, message: string) {
  const p = v(this).payment;
  this.attach(JSON.stringify(p), 'application/json');
  expect(p.id, 'payment saved').toBeFalsy();
  expect(p.errors.join(' | ')).toContain(message);
});

Then('the payment should not be stored with fractions of a cent', async function (this: CommonWorld) {
  const p = v(this).payment;
  this.attach(JSON.stringify(p), 'application/json');
  if (!p.id) return; // rejected outright is fine
  expect(p.stored, 'stored payment amount (should be whole cents)').toBe(Math.round(p.stored * 100) / 100);
});

// ---------------------------------------------------------------- role permissions enforced by the API
// The shared Dispatcher user, working in the admin's franchisee. Its role has SERVICE_AREAS_VIEW
// only and nothing for Job Types / Job Sources (the UI shows Access Denied for those pages).

async function dispatcherInAdminFranchisee(w: CommonWorld) {
  const admin = await w.api('admin');
  return { admin, disp: await w.apiForFranchisee('dispatch', admin.franchiseeId) };
}

/** True when the API refused the call (GraphQL error or success:false), false when it went through. */
function refused(r: any) {
  const body = r?.payload ?? r;
  return (r?.errors?.length ?? 0) > 0 || body?.success === false || (r?.status && r.status >= 400);
}
const summary = (r: any) => JSON.stringify({ success: (r?.payload ?? r)?.success, message: (r?.payload ?? r)?.message, errors: (r?.errors ?? []).map((e: any) => e.message) }).slice(0, 240);

Then('a Dispatcher should not be able to create a service area', async function (this: CommonWorld) {
  const { disp } = await dispatcherInAdminFranchisee(this);
  const sa = this.builder.serviceArea().build();
  const r: any = await disp.client.mutate('createServiceArea', { input: sa.toApiInput(disp.franchiseeId) }, { select: 'success message serviceArea { serviceAreaId }', allowFailure: true });
  const id = (r.payload ?? r)?.serviceArea?.serviceAreaId;
  if (id) this.created.serviceAreaIds.push(id);
  this.attach(`Dispatcher createServiceArea -> ${summary(r)}`, 'text/plain');
  expect(refused(r) && !id, 'Dispatcher (view-only) created a service area').toBe(true);
});

Then('a Dispatcher should not be able to edit the service area', async function (this: CommonWorld) {
  const { disp } = await dispatcherInAdminFranchisee(this);
  // Same name as now: nothing changes even if the edit is wrongly allowed.
  const r: any = await disp.client.mutate('updateServiceArea', { serviceAreaId: this.data.serviceArea!.id, input: { name: this.data.serviceArea!.name } }, { select: 'success message', allowFailure: true });
  this.attach(`Dispatcher updateServiceArea (unchanged name) -> ${summary(r)}`, 'text/plain');
  expect(refused(r), 'Dispatcher (view-only) edited a service area').toBe(true);
});

Then('a Dispatcher should not be able to delete the service area', async function (this: CommonWorld) {
  const { admin, disp } = await dispatcherInAdminFranchisee(this);
  const r: any = await disp.client.mutate('deleteServiceArea', { serviceAreaId: this.data.serviceArea!.id }, { select: 'success message', allowFailure: true });
  this.attach(`Dispatcher deleteServiceArea -> ${summary(r)}`, 'text/plain');
  const still = (await admin.serviceAreas(this.data.serviceArea!.name)).some((s: any) => (s.serviceAreaId ?? s.id) === this.data.serviceArea!.id);
  expect(refused(r) && still, `Dispatcher (view-only) deleted a service area (still listed: ${still})`).toBe(true);
});

Then('a Dispatcher should not be able to edit job type {string}', async function (this: CommonWorld, name: string) {
  const { admin, disp } = await dispatcherInAdminFranchisee(this);
  const list: any = await admin.client.query('listJobTypesByFranchisee', { franchiseeId: admin.franchiseeId, limit: 100 }, { select: 'jobTypes { jobTypeId name description displayOrder days hours minutes status }' });
  const t = (list.jobTypes as any[]).find((x) => x.name === name);
  expect(t, `job type ${name}`).toBeTruthy();
  const input = { franchiseeId: admin.franchiseeId, name: t.name, description: t.description, displayOrder: t.displayOrder, days: t.days, hours: t.hours, minutes: t.minutes, status: t.status };
  const r: any = await disp.client.mutate('updateJobType', { jobTypeId: t.jobTypeId, input }, { select: 'success message', allowFailure: true });
  this.attach(`Dispatcher updateJobType "${name}" (current values) -> ${summary(r)}`, 'text/plain');
  expect(refused(r), 'Dispatcher (no Job Types access) edited a job type').toBe(true);
});

Then('a Dispatcher should not be able to edit the first job source', async function (this: CommonWorld) {
  const { admin, disp } = await dispatcherInAdminFranchisee(this);
  const list: any = await admin.client.query('listJobSourcesByFranchisee', { franchiseeId: admin.franchiseeId, limit: 100 }, { select: 'jobSources { jobSourceId name description displayOrder }' });
  const s = (list.jobSources as any[])[0];
  const r: any = await disp.client.mutate('updateJobSource', { jobSourceId: s.jobSourceId, input: { franchiseeId: admin.franchiseeId, name: s.name, description: s.description, displayOrder: s.displayOrder } }, { select: 'success message', allowFailure: true });
  this.attach(`Dispatcher updateJobSource "${s.name}" (current values) -> ${summary(r)}`, 'text/plain');
  expect(refused(r), 'Dispatcher (no Job Sources access) edited a job source').toBe(true);
});

Then('a Dispatcher should not be able to edit a department', async function (this: CommonWorld) {
  const { admin, disp } = await dispatcherInAdminFranchisee(this);
  const deps: any = await admin.client.query('departments', {}, { select: 'departments { departmentId name }' });
  const dep = deps.departments?.[0];
  if (!dep) return 'skipped';
  const r: any = await disp.client.mutate('updateDepartment', { departmentId: dep.departmentId, input: { name: dep.name } }, { select: 'success message', allowFailure: true });
  this.attach(`Dispatcher updateDepartment "${dep.name}" (same name) -> ${summary(r)}`, 'text/plain');
  expect(refused(r), 'Dispatcher edited a department').toBe(true);
});

Then("a Dispatcher should not be able to edit another team member's profile", async function (this: CommonWorld) {
  const { admin, disp } = await dispatcherInAdminFranchisee(this);
  const users = await admin.users({ canBeAssignedToJobs: true });
  const u = users.find((x: any) => /qatech/i.test(`${x.firstName}${x.lastName}`)) ?? users[0];
  // Same first name: nothing changes even if the edit is wrongly allowed.
  const r: any = await disp.client.mutate('updateUser', { userId: u.userId, input: { franchiseeId: admin.franchiseeId, firstName: u.firstName } }, { select: 'success message', allowFailure: true });
  this.attach(`Dispatcher updateUser on ${u.firstName} ${u.lastName} (same first name) -> ${summary(r)}`, 'text/plain');
  expect(refused(r), "Dispatcher (no Team access) edited another member's profile").toBe(true);
});
