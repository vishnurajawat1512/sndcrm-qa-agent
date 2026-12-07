/**
 * Cross-franchisee isolation checks in the web app: no data left over after switching franchisee,
 * direct links to the other franchisee's records, and independent sessions for the shared user.
 */
import { Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { BrowserContext, Page } from 'playwright';
import { credentials, ENV, type IsolationTenantKey } from '../../config/env';
import { CommonWorld } from '../support/commonWorld';
import { SELECTOR } from '../support/constants';
import { isolationRoleLabel } from '../support/isolation';
import { isolationTenants, MULTI_TENANT_UI, switchTenant, tenantFor } from './isolation.steps';

function asKey(value: string): IsolationTenantKey {
  if (value !== 'A' && value !== 'B') throw new Error(`Unexpected isolation tenant "${value}"`);
  return value;
}

function marker(world: CommonWorld, key: IsolationTenantKey) {
  const m = tenantFor(world, key).client?.marker;
  if (!m) throw new Error(`Tenant ${key} fixtures are missing`);
  return m;
}

/** Waits until a job page settles on the job, a denial, or a not-found state. */
async function settleJobPage(page: Page) {
  await page
    .locator('body')
    .getByText(/Access Denied|not found|no access|Job #\d+/i)
    .first()
    .waitFor({ timeout: 20_000 })
    .catch(() => undefined);
}

When(
  'the shared user switches from franchisee {string} to {string} after viewing its client',
  MULTI_TENANT_UI,
  async function (this: CommonWorld, from: string, to: string) {
    const fromKey = asKey(from);
    const toKey = asKey(to);
    const clients = this.pages.clients;
    await switchTenant(this, fromKey, 'shared');
    await clients.open();
    await clients.search(marker(this, fromKey));
    await expect(clients.tableRows.filter({ hasText: marker(this, fromKey) }), `${fromKey}'s client must be on screen before switching`).toHaveCount(1);
    await switchTenant(this, toKey, 'shared');
  },
);

Then(
  "no franchisee {string} data should remain on screen in franchisee {string}",
  MULTI_TENANT_UI,
  async function (this: CommonWorld, from: string, to: string) {
    const fromKey = asKey(from);
    const toKey = asKey(to);
    const target = tenantFor(this, toKey);
    const leftover = marker(this, fromKey);

    expect(this.pages.shell.franchiseeFromUrl(), 'URL must point at the newly selected franchisee').toBe(target.id);
    await this.pages.shell.expectSelectedFranchisee(target.name, isolationRoleLabel(target.role));
    expect(await this.page.locator('body').innerText(), `${fromKey}'s client appears on ${toKey}'s screen right after switching`).not.toContain(leftover);

    const clients = this.pages.clients;
    await clients.open();
    expect(await this.page.locator(SELECTOR.pageContent).first().innerText(), `${toKey}'s client list shows ${fromKey}'s client`).not.toContain(leftover);
    await clients.search(leftover);
    await expect(clients.tableRows.filter({ hasText: leftover }), `${toKey}'s client search finds ${fromKey}'s client`).toHaveCount(0);

    const results = await this.pages.shell.globalSearchAllowingNone(leftover);
    expect(results.filter((r) => r.includes(leftover)), `${toKey}'s global search returns ${fromKey}'s client`).toEqual([]);
    await this.page.keyboard.press('Escape');
  },
);

Then(
  "opening franchisee {string}'s job number under franchisee {string} should not show its data",
  MULTI_TENANT_UI,
  async function (this: CommonWorld, target: string, own: string) {
    const targetKey = asKey(target);
    const ownKey = asKey(own);
    const foreign = tenantFor(this, targetKey);
    await switchTenant(this, ownKey, 'shared');
    // Job numbers are per franchisee, so this URL may legitimately open the own franchisee's job with the same number.
    await this.page.goto(`${ENV.baseUrl}/${tenantFor(this, ownKey).id}/dashboard/jobs/${foreign.job!.number}`, { waitUntil: 'domcontentloaded' });
    await settleJobPage(this.page);
    // The job page has a single <main>, so read the whole page (the sidebar never shows client names).
    const text = await this.page.locator('body').innerText();
    this.attach(`Opened ${ownKey}'s URL with ${targetKey}'s job number ${foreign.job!.number}:\n${text.slice(0, 300)}`, 'text/plain');
    expect(text, `${ownKey} rendered ${targetKey}'s job`).not.toContain(marker(this, targetKey));
  },
);

Then(
  "opening franchisee {string}'s job link while franchisee {string} is selected should not show its data under {string}'s role",
  MULTI_TENANT_UI,
  async function (this: CommonWorld, target: string, own: string, ownAgain: string) {
    const targetKey = asKey(target);
    const ownKey = asKey(own);
    expect(asKey(ownAgain)).toBe(ownKey);
    const foreign = tenantFor(this, targetKey);
    await switchTenant(this, ownKey, 'shared');
    await this.page.goto(`${ENV.baseUrl}/${foreign.id}/dashboard/jobs/${foreign.job!.number}`, { waitUntil: 'domcontentloaded' });
    await settleJobPage(this.page);
    // The job page has a single <main>, so read the whole page (the sidebar never shows client names).
    const text = await this.page.locator('body').innerText();
    this.attach(`Opened ${targetKey}'s job link while ${ownKey} was selected; landed on ${this.page.url()}:\n${text.slice(0, 300)}`, 'text/plain');
    if (text.includes(marker(this, targetKey))) {
      // Showing the record is only acceptable if the app moved the user into the owning franchisee with that role.
      await this.pages.shell.expectSelectedFranchisee(foreign.name, isolationRoleLabel(foreign.role));
      expect(this.pages.shell.franchiseeFromUrl()).toBe(foreign.id);
    }
  },
);

// ---------------------------------------------------------------- two sessions for the shared user

async function signInSecondSession(world: CommonWorld): Promise<{ context: BrowserContext; page: Page }> {
  const context = await CommonWorld.browser.newContext({ baseURL: ENV.baseUrl, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const { email, password } = credentials('dispatch');
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder('Email Address').fill(email);
  await page.getByPlaceholder('Password').fill(password);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
  return { context, page };
}

When(
  'a second, separate session of the shared user switches to franchisee {string}',
  MULTI_TENANT_UI,
  async function (this: CommonWorld, to: string) {
    const toKey = asKey(to);
    const tenants = isolationTenants(this);
    const target = tenants[toKey];
    const { context, page } = await signInSecondSession(this);
    try {
      const currentId = new URL(page.url()).pathname.split('/')[1];
      const current = (['A', 'B'] as const).map((k) => tenants[k]).find((t) => t.id === currentId);
      if (!current) throw new Error(`Second session landed on unexpected franchisee ${currentId}`);
      if (current.id !== target.id) {
        const openNavigation = page.getByRole('button', { name: 'Open navigation menu', exact: true });
        if (await openNavigation.isVisible()) await openNavigation.click();
        await page.getByRole('button').filter({ hasText: current.name }).filter({ hasText: isolationRoleLabel(current.role) }).first().click();
        const applied = page.waitForResponse((r) => r.url().includes('/api/auth/me') && r.status() === 200, { timeout: 30_000 });
        await page.getByRole('dialog').getByRole('button').filter({ hasText: target.name }).filter({ hasText: isolationRoleLabel(target.role) }).click();
        await page.waitForURL(new RegExp(`/${target.id}/dashboard`));
        await applied;
      }
      this.attach(`Second session is on ${page.url()}`, 'text/plain');
    } finally {
      await context.close();
    }
  },
);

Then(
  'the first session should still be in franchisee {string} with only its own data',
  MULTI_TENANT_UI,
  async function (this: CommonWorld, own: string) {
    const ownKey = asKey(own);
    const tenant = tenantFor(this, ownKey);
    const otherKey: IsolationTenantKey = ownKey === 'A' ? 'B' : 'A';
    await this.page.reload({ waitUntil: 'domcontentloaded' });
    await this.pages.shell.waitForReady();
    expect(this.pages.shell.franchiseeFromUrl(), 'First session changed franchisee').toBe(tenant.id);
    await this.pages.shell.expectSelectedFranchisee(tenant.name, isolationRoleLabel(tenant.role));
    const clients = this.pages.clients;
    await clients.open();
    expect(this.pages.shell.franchiseeFromUrl()).toBe(tenant.id);
    await clients.search(marker(this, ownKey));
    await expect(clients.tableRows.filter({ hasText: marker(this, ownKey) })).toHaveCount(1);
    await clients.search(marker(this, otherKey));
    await expect(clients.tableRows.filter({ hasText: marker(this, otherKey) })).toHaveCount(0);
  },
);
