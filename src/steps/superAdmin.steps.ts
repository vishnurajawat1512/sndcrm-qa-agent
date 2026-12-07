/**
 * Super Admin module (SCRUM-435). Writes are limited to: a notification targeted at the isolation
 * test franchisee B (turned off again), and a create-wizard draft that is deleted at the end.
 */
import { After, Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { ENV, USERS } from '../../config/env';
import { ApiClient } from '../api/apiClient';
import type { CommonWorld } from '../support/commonWorld';
import { TIMEOUT } from '../support/constants';
import type { SuperAdminSection } from '../pages/superAdmin/SuperAdminPage';

const state = new WeakMap<CommonWorld, Record<string, any>>();
const s = (w: CommonWorld) => (state.has(w) ? state.get(w)! : (state.set(w, {}), state.get(w)!));
const SA = () => ENV.isolationUsers.superAdmin;

/** A notification sent by a scenario is turned off even when the scenario fails part-way. */
After({ tags: '@super-admin' }, async function (this: CommonWorld) {
  const subject = s(this).subject;
  if (!subject || s(this).turnedOff) return;
  try {
    await this.newContext(path.join(ENV.paths.auth, 'super-admin.storage.json'));
    await this.pages.superAdmin.openSection('Notifications');
    const off = this.pages.superAdmin.rows().filter({ hasText: subject }).getByRole('button', { name: 'Turn off', exact: true });
    if (await off.isVisible({ timeout: 5000 }).catch(() => false)) await off.click();
  } catch (e) {
    this.attach(`Could not turn off notification "${subject}": ${(e as Error).message}`, 'text/plain');
  }
});

/** Drafts created by a scenario are deleted even when it fails part-way. */
After({ tags: '@super-admin' }, async function (this: CommonWorld) {
  const v = s(this).draft;
  if (!v || s(this).draftDeleted) return;
  try {
    await this.newContext(path.join(ENV.paths.auth, 'super-admin.storage.json'));
    await deleteDraft(this, v.name);
  } catch (e) {
    this.attach(`Could not delete draft "${v.name}": ${(e as Error).message}`, 'text/plain');
  }
});

async function deleteDraft(world: CommonWorld, name: string) {
  await world.pages.superAdmin.openSection('Franchisees');
  await world.page.getByRole('button', { name: /^Drafts/ }).or(world.page.getByRole('tab', { name: /^Drafts/ })).first().click();
  const item = world.page.locator('main').getByText(name).first();
  if (!(await item.isVisible({ timeout: 5000 }).catch(() => false))) return;
  const card = item.locator('xpath=ancestor::*[.//button[normalize-space()="Delete"]][1]');
  await card.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = world.page.locator('[role=alertdialog], [role=dialog]').filter({ hasText: 'Delete draft?' }).last();
  if (await confirm.isVisible({ timeout: 3000 }).catch(() => false)) await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(item).toBeHidden({ timeout: TIMEOUT.network });
  s(world).draftDeleted = true;
}

/** Browser session for Super Admin from the cached API token (no login form, no OTP). */
Given('I am logged in as Super Admin', async function (this: CommonWorld) {
  const api = await ApiClient.loginWith('super-admin', SA().email, SA().password);
  const token = (api as any).session.accessToken as string;
  await api.dispose();
  const exp = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp * 1000;
  const file = path.join(ENV.paths.auth, 'super-admin.storage.json');
  fs.writeFileSync(file, JSON.stringify({ cookies: [], origins: [{ origin: ENV.baseUrl, localStorage: [{ name: 'auth_tokens', value: JSON.stringify({ accessToken: token, expiresAt: exp }) }, { name: 'access_token', value: token }] }] }));
  await this.context?.close().catch(() => undefined);
  await this.newContext(file);
  await this.pages.superAdmin.openSection('Dashboard');
});

When('I open the Super Admin {string} section', async function (this: CommonWorld, section: SuperAdminSection) {
  await this.pages.superAdmin.openSection(section);
});

Then('opening the Super Admin panel should send me to my franchisee dashboard', async function (this: CommonWorld) {
  for (const p of ['/super-admin/dashboard', '/super-admin/franchisees', '/super-admin/audit-log']) {
    await this.page.goto(`${ENV.baseUrl}${p}`, { waitUntil: 'domcontentloaded' });
    await this.page.waitForURL((u) => !u.pathname.startsWith('/super-admin'), { timeout: TIMEOUT.network }).catch(() => undefined);
    await this.page.waitForTimeout(1500);
    expect(new URL(this.page.url()).pathname, `${p} for a franchisee user`).not.toMatch(/^\/super-admin/);
    await expect(this.page.getByText('System Control Panel')).toHaveCount(0);
  }
});

// ------------------------------------------------------------------ dashboard totals

Then('the Super Admin dashboard totals should match the franchisee list and the phone inventory', async function (this: CommonWorld) {
  const sa = this.pages.superAdmin;
  await sa.openSection('Dashboard');
  const dash = { total: await sa.card('Total Franchisees'), active: await sa.card('Active Accounts'), suspended: await sa.card('Suspended'), phones: await sa.card('Phone Numbers Assigned') };
  await sa.openSection('Franchisees');
  const listed = await sa.listedTotal();
  await sa.chooseFilter('Status', 'Suspended');
  const suspended = await sa.listedTotal().catch(async () => (await sa.rows().count()));
  await sa.openSection('Phone Numbers');
  const assigned = await sa.card('Assigned');
  const found = { total: listed, suspended, phones: assigned };
  this.attach(JSON.stringify({ dashboard: dash, lists: found }, null, 2), 'application/json');
  expect({ total: dash.total, suspended: dash.suspended, phones: dash.phones }).toEqual(found);
});

// ------------------------------------------------------------------ franchisee list

When('I search the franchisee list for {string}', async function (this: CommonWorld, term: string) {
  await this.pages.superAdmin.search(term);
});

Then('every franchisee listed should match {string}', async function (this: CommonWorld, term: string) {
  const rows = await this.pages.superAdmin.rows().allInnerTexts();
  expect(rows.length, 'rows found').toBeGreaterThan(0);
  const misses = rows.filter((r) => !r.toLowerCase().includes(term.toLowerCase()));
  expect(misses).toEqual([]);
});

When('I filter the Super Admin list by {string} {string}', async function (this: CommonWorld, label: string, option: string) {
  await this.pages.superAdmin.chooseFilter(label, option);
});

Then('every row should show {string} in the {string} column', async function (this: CommonWorld, value: string, header: string) {
  const col = await this.pages.superAdmin.column(header);
  this.attach(col.join('\n'), 'text/plain');
  expect(col.length, 'rows found').toBeGreaterThan(0);
  const ok = value.split('|').map((v) => v.toLowerCase());
  expect(col.filter((c) => !ok.some((v) => c.toLowerCase().startsWith(v)))).toEqual([]);
});

Then('clicking the {string} header should sort the franchisee list ascending and then descending', async function (this: CommonWorld, header: string) {
  const sa = this.pages.superAdmin;
  const norm = (a: string[]) => a.map((v) => v.split('\n')[0].trim().toLowerCase());
  await sa.clickHeader(header);
  const first = norm(await sa.column(header));
  await sa.clickHeader(header);
  const second = norm(await sa.column(header));
  const asc = [...first].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  this.attach(`after 1st click: ${first.join(' | ')}\nafter 2nd click: ${second.join(' | ')}`, 'text/plain');
  const isAsc = (a: string[]) => a.every((v, i) => i === 0 || a[i - 1].localeCompare(v, undefined, { numeric: true }) <= 0);
  const isDesc = (a: string[]) => a.every((v, i) => i === 0 || a[i - 1].localeCompare(v, undefined, { numeric: true }) >= 0);
  expect(isAsc(first) || isDesc(first), `${header} after one click is sorted`).toBe(true);
  expect(isAsc(first) ? isDesc(second) : isAsc(second), `${header} reverses on the second click`).toBe(true);
  expect(asc.length).toBe(first.length);
});

When('I open franchisee {string} in the Super Admin panel', async function (this: CommonWorld, name: string) {
  const sa = this.pages.superAdmin;
  await sa.openSection('Franchisees');
  await sa.openFranchisee(name);
  s(this).franchiseeName = name;
});

Then('the Overview tab should show the business name, owner email and account ID', async function (this: CommonWorld) {
  const panel = await this.pages.superAdmin.openTab('Overview');
  const text = await panel.innerText();
  expect(text).toContain(s(this).franchiseeName);
  expect(text).toMatch(/OWNER EMAIL\s+\S+@\S+/i);
  const id = new URL(this.page.url()).pathname.split('/').pop()!;
  expect(text.toUpperCase()).toContain(id.toUpperCase());
});

Then('the {string} tab should list {string}', async function (this: CommonWorld, tab: string, values: string) {
  const panel = await this.pages.superAdmin.openTab(tab);
  const text = await panel.innerText();
  this.attach(text.slice(0, 1500), 'text/plain');
  for (const v of values.split(/,\s*/).map((x) => (x === '$ADMIN_EMAIL' ? USERS.admin.email : x))) expect(text, `${tab} tab`).toContain(v);
});

Then('the {string} tab should list at least one row', async function (this: CommonWorld, tab: string) {
  const panel = await this.pages.superAdmin.openTab(tab);
  await expect(panel.locator('tbody tr, [role=row]').first()).toBeVisible({ timeout: TIMEOUT.network });
});

Then('the Roles tab should let Super Admin create and edit roles', async function (this: CommonWorld) {
  const panel = await this.pages.superAdmin.openTab('Roles');
  const text = (await panel.innerText()).replace(/\s+/g, ' ');
  this.attach(text.slice(0, 600), 'text/plain');
  const create = await panel.getByRole('button', { name: /create|add|new role/i }).count();
  const edit = await panel.getByRole('button', { name: /edit/i }).count();
  expect({ readOnly: /read-only/i.test(text), create: create > 0, edit: edit > 0 }, 'SCRUM-435: "Roles and permissions: create, edit and assign"').toEqual({ readOnly: false, create: true, edit: true });
});

// ------------------------------------------------------------------ onboarding wizard

When('I start creating a franchisee', async function (this: CommonWorld) {
  await this.pages.superAdmin.openSection('Franchisees');
  await this.page.getByRole('button', { name: 'Create Franchisee' }).first().click();
  await this.page.waitForURL(/\/franchisees\/new/, { timeout: TIMEOUT.network });
  await expect(this.page.locator('input[name=ownerEmail]')).toBeVisible({ timeout: TIMEOUT.network });
});

When('I click Continue', async function (this: CommonWorld) {
  await this.page.getByRole('button', { name: 'Continue' }).click();
  await this.page.waitForTimeout(800);
});

Then('the wizard should show the steps {string} with {string} current', async function (this: CommonWorld, steps: string, current: string) {
  const w = await this.pages.superAdmin.wizardSteps();
  expect(w.names).toEqual(steps.split(/,\s*/));
  expect(w.heading.toLowerCase()).toContain(current.toLowerCase());
});

Then('the wizard should show the errors:', async function (this: CommonWorld, table: { raw(): string[][] }) {
  const text = await this.pages.superAdmin.mainText();
  for (const [msg] of table.raw()) expect(text).toContain(msg);
});

When('I fill the account step for a QA franchisee and continue', async function (this: CommonWorld) {
  const tag = Date.now().toString(36);
  const v = { name: `QA Draft ${tag}`, first: 'Qa', last: 'Draft', email: `qa.draft.${tag}@example.com` };
  s(this).draft = v;
  await this.pages.superAdmin.fillWizardAccount(v);
  await this.page.getByRole('button', { name: 'Continue' }).click();
  await this.page.waitForTimeout(3000);
});

When('I leave the wizard', async function (this: CommonWorld) {
  await this.pages.superAdmin.openSection('Franchisees');
});

Then('the draft should be listed under Drafts at step {string} and resume with its values', async function (this: CommonWorld, step: string) {
  const v = s(this).draft;
  await this.page.getByRole('button', { name: /^Drafts/ }).or(this.page.getByRole('tab', { name: /^Drafts/ })).first().click();
  const item = this.page.locator('main').getByText(v.name).first();
  await expect(item, `draft "${v.name}" listed`).toBeVisible({ timeout: TIMEOUT.network });
  const card = item.locator('xpath=ancestor::*[.//button[normalize-space()="Continue"]][1]');
  const cardText = (await card.innerText()).replace(/\s+/g, ' ');
  this.attach(cardText, 'text/plain');
  s(this).draftSaved = true;
  expect(cardText).toMatch(new RegExp(`Step:\\s*${step}`, 'i'));
  await card.getByRole('button', { name: 'Continue' }).click();
  await this.page.waitForTimeout(2000);
  const text = await this.pages.superAdmin.mainText();
  const values = await this.page.locator('main input').evaluateAll((es) => es.map((e) => (e as HTMLInputElement).value));
  this.attach(`Resumed page: ${text.slice(0, 600)}\ninputs: ${values.join(' | ')}`, 'text/plain');
  expect(text.toLowerCase(), 'resumed on the saved step').toContain(step.toLowerCase());
});

Then('I delete the draft', async function (this: CommonWorld) {
  if (s(this).draft) await deleteDraft(this, s(this).draft.name);
});

// ------------------------------------------------------------------ phone numbers

Then('releasing a phone number should ask for confirmation, and Cancel should keep it', async function (this: CommonWorld) {
  const sa = this.pages.superAdmin;
  const before = await sa.listedTotal();
  const row = sa.rows().filter({ has: this.page.getByRole('button', { name: 'Release' }) }).first();
  const number = (await row.locator('td').first().innerText()).trim();
  await row.getByRole('button', { name: 'Release' }).click();
  const text = await sa.confirmDialog('Cancel');
  this.attach(`Dialog: ${text}`, 'text/plain');
  expect(text).toContain(number);
  expect(text).toMatch(/cannot be undone/i);
  await sa.openSection('Phone Numbers');
  expect(await sa.listedTotal()).toBe(before);
  await expect(sa.rows().filter({ hasText: number })).toHaveCount(1);
});

Then('unassigning a phone number should ask for confirmation, and Cancel should keep it assigned', async function (this: CommonWorld) {
  const sa = this.pages.superAdmin;
  const row = sa.rows().filter({ has: this.page.getByRole('button', { name: 'Unassign' }) }).first();
  const number = (await row.locator('td').first().innerText()).trim();
  await row.getByRole('button', { name: 'Unassign' }).click();
  const d = this.page.getByRole('alertdialog').or(this.page.getByRole('dialog')).first();
  const asked = await d.isVisible({ timeout: 3000 }).catch(() => false);
  if (asked) this.attach(`Dialog: ${await sa.confirmDialog('Cancel')}`, 'text/plain');
  await sa.openSection('Phone Numbers');
  await expect(sa.rows().filter({ hasText: number }).first()).toContainText('Assigned');
  expect(asked, 'Unassign asks for confirmation before removing a number from a franchisee').toBe(true);
});

// ------------------------------------------------------------------ notifications and audit log

When('I send a {string} notification targeted only at the isolation franchisee {string}', async function (this: CommonWorld, display: 'Banner' | 'Notification', key: 'A' | 'B') {
  const sa = this.pages.superAdmin;
  const target = ENV.isolationTenants[key];
  await sa.openSection('Notifications');
  const main = sa.main;
  await main.getByRole('button', { name: 'Targeted', exact: true }).click();
  await main.getByRole('button', { name: display, exact: true }).click();
  // "Search franchisees..." is a combobox button that opens a searchable list.
  await main.getByText('Search franchisees...').first().click();
  const search = this.page.locator('[cmdk-input], [role=dialog] input, [data-radix-popper-content-wrapper] input, input[placeholder*="Search franchisees" i]').last();
  if (await search.isVisible({ timeout: 3000 }).catch(() => false)) await search.fill(target.name);
  else await this.page.keyboard.type(target.name);
  await this.page.getByRole('option', { name: new RegExp(`^${target.name}`) }).or(this.page.locator('[data-radix-popper-content-wrapper]').getByText(target.name, { exact: true })).first().click();
  await this.page.keyboard.press('Escape');
  await this.page.waitForTimeout(1500);
  const recipients = Number((await sa.mainText()).match(/Send to (\d+) Recipients?/)?.[1] ?? NaN);
  s(this).recipients = recipients;
  // Safety: never broadcast. A single franchisee has a handful of users at most.
  expect(recipients, `recipients after targeting "${target.name}" only`).toBeLessThanOrEqual(15);
  const subject = `QA SCRUM-435 targeted ${display.toLowerCase()} ${Date.now().toString(36)}`;
  s(this).subject = subject;
  await main.getByLabel(/Subject/i).or(main.locator('input[name=subject]')).first().fill(subject);
  await main.getByLabel(/Message/i).or(main.locator('textarea')).first().fill('Automated QA check for SCRUM-435. Please ignore; it is turned off right after sending.');
  await main.getByRole('button', { name: /^Send to \d+ Recipients?$/ }).click();
  const confirm = this.page.locator('[role=alertdialog], [role=dialog]').filter({ has: this.page.getByRole('button', { name: /^(send|confirm)/i }) }).last();
  if (await confirm.isVisible({ timeout: 2000 }).catch(() => false)) await confirm.getByRole('button', { name: /^(send|confirm)/i }).last().click();
  await this.page.waitForTimeout(2500);
});

Then('the notification history should list it with its recipients', async function (this: CommonWorld) {
  const row = this.pages.superAdmin.rows().filter({ hasText: s(this).subject }).first();
  await expect(row, 'sent notification in Notification History').toBeVisible({ timeout: TIMEOUT.network });
  const text = (await row.innerText()).replace(/\s+/g, ' ');
  this.attach(text, 'text/plain');
  expect(text).toContain('Targeted');
  expect(text).toContain(String(s(this).recipients));
});

When('I turn the notification off from the history', async function (this: CommonWorld) {
  const row = this.pages.superAdmin.rows().filter({ hasText: s(this).subject }).first();
  const off = row.getByRole('button', { name: 'Turn off', exact: true });
  await expect(off, 'a "Turn off" action on the sent notification').toBeVisible({ timeout: TIMEOUT.visible });
  await off.click();
  s(this).turnedOff = true;
  await this.page.waitForTimeout(2000);
});

Then('its status should be {string}', async function (this: CommonWorld, status: string) {
  const row = this.pages.superAdmin.rows().filter({ hasText: s(this).subject }).first();
  await expect(row).toContainText(new RegExp(status, 'i'), { timeout: TIMEOUT.network });
});

Then('the Audit Log should record {string} for the notification by Super Admin', async function (this: CommonWorld, action: string) {
  const sa = this.pages.superAdmin;
  await sa.openSection('Audit Log');
  const row = sa.rows().filter({ hasText: s(this).subject }).filter({ hasText: new RegExp(action, 'i') }).first();
  await expect(row, `audit entry "${action}" for "${s(this).subject}"`).toBeVisible({ timeout: TIMEOUT.network });
  await expect(row).toContainText(SA().email);
});

Then('filtering the Audit Log by entity type {string} should list only {string} entries', async function (this: CommonWorld, type: string, word: string) {
  const sa = this.pages.superAdmin;
  await sa.openSection('Audit Log');
  await sa.chooseFilter('Entity type', type);
  const actions = await sa.column('Action');
  this.attach(actions.join('\n'), 'text/plain');
  expect(actions.length).toBeGreaterThan(0);
  expect(actions.filter((a) => !new RegExp(word, 'i').test(a))).toEqual([]);
});

Then('exporting the Audit Log should download a CSV with a header row', async function (this: CommonWorld) {
  const sa = this.pages.superAdmin;
  await sa.openSection('Audit Log');
  const [download] = await Promise.all([this.page.waitForEvent('download', { timeout: TIMEOUT.network }), sa.main.getByRole('button', { name: 'Export CSV' }).click()]);
  const file = path.join(ENV.paths.reports, 'downloads', download.suggestedFilename());
  await download.saveAs(file);
  const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  this.attach(lines.slice(0, 4).join('\n'), 'text/plain');
  expect(download.suggestedFilename()).toMatch(/\.csv$/i);
  expect(lines[0]).toMatch(/action/i);
  expect(lines.length).toBeGreaterThan(1);
});
