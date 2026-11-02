import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { credentials, ENV, type Role } from '../../config/env';
import { RequirementVerifier } from '../agent/requirementVerifier';
import { UiIntegrity, type IntegrityIssue } from '../core/uiIntegrity';
import type { BasePage } from '../pages/BasePage';
import { MESSAGES, NAV_ROUTES, NO_MATCH_SEARCH, TIMEOUT, URL_PATTERN, type CommonWorld, type NavSection } from '../support/commonWorld';
import { cachedFranchiseeId, invalidateAuth, saveAuthStorage, saveFranchiseeId } from '../support/session';

// ---------- authentication ----------
Given('I am on the login page', async function (this: CommonWorld) {
  await this.pages.login.open();
});

When('I log in as {string}', async function (this: CommonWorld, role: Role) {
  const { email, password } = credentials(role);
  await this.pages.login.login(email, password);
});

When('I log in as {string} with password {string}', async function (this: CommonWorld, role: Role, password: string) {
  await this.pages.login.login(credentials(role).email, password);
});

Given('I am logged in as {string}', async function (this: CommonWorld, role: Role) {
  this.role = role;
  const shell = this.pages.shell;
  // The login API is rate limited: reuse the cached browser session and open the dashboard directly.
  const fid = cachedFranchiseeId(role);
  if (fid) {
    await this.page.goto(`${ENV.baseUrl}/${fid}/dashboard`, { waitUntil: 'domcontentloaded' });
    await this.page.waitForURL(URL_PATTERN.dashboardOrLogin, { timeout: TIMEOUT.visible }).catch(() => undefined);
    await shell.isVisible(shell.el.brandLogo, TIMEOUT.network);
  }
  if (!fid || !URL_PATTERN.dashboard.test(this.page.url())) {
    invalidateAuth(role);
    await this.pages.login.open();
    const { email, password } = credentials(role);
    await this.pages.login.login(email, password);
    await this.pages.login.expectLoggedIn();
    await saveAuthStorage(this.context, role);
  }
  await shell.waitForReady();
  this.franchiseeId = shell.franchiseeFromUrl();
  saveFranchiseeId(role, this.franchiseeId);
});

Then('I should land on the dashboard', async function (this: CommonWorld) {
  await this.pages.login.expectLoggedIn();
  await this.pages.shell.expectVisible(this.pages.shell.el.brandLogo);
  this.franchiseeId = this.pages.shell.franchiseeFromUrl();
});

Then('the login should be rejected', async function (this: CommonWorld) {
  await this.pages.login.expectLoginRejected();
});

When('I toggle password visibility', async function (this: CommonWorld) {
  this.data.passwordType = await this.pages.login.togglePasswordVisibility();
});

Then('the password should be shown as plain text', async function (this: CommonWorld) {
  expect(this.data.passwordType).toBe('text');
});

When('I submit the login form without credentials', async function (this: CommonWorld) {
  await this.pages.login.submit();
});

When('I submit the login form with email {string} and password {string}', async function (this: CommonWorld, email: string, password: string) {
  await this.pages.login.fillCredentials(email, password);
  await this.pages.login.submit();
});

Then('the login form should require a valid email and a password', async function (this: CommonWorld) {
  await this.pages.login.expectValidationMessages([MESSAGES.invalidEmail, MESSAGES.passwordRequired]);
});

Then('the login form should reject the email format and the short password', async function (this: CommonWorld) {
  await this.pages.login.expectValidationMessages([MESSAGES.invalidEmail, MESSAGES.passwordTooShort]);
});

When('I follow the forgot password link', async function (this: CommonWorld) {
  await this.pages.login.openForgotPassword();
});

Then('the forgot password page should be displayed', async function (this: CommonWorld) {
  await this.pages.forgotPassword.expectDisplayed();
});

// ---------- navigation ----------
Given('I open the {string} page', async function (this: CommonWorld, name: string) {
  await this.pageByName(name).open();
});

When('I navigate to {string} from the sidebar', async function (this: CommonWorld, section: NavSection) {
  await this.pages.shell.navigate(section);
});

Then('the browser should show the {string} route', async function (this: CommonWorld, route: string) {
  await expect(this.page).toHaveURL(new RegExp(`${route}$`));
});

Then('the {string} section should be open', async function (this: CommonWorld, section: NavSection) {
  await expect(this.page).toHaveURL(new RegExp(`/dashboard${NAV_ROUTES[section]}$`));
});

Then('the {string} page should be displayed', async function (this: CommonWorld, name: string) {
  const po = this.pageByName(name);
  await po.waitForReady();
  if (po.route !== undefined) await expect(this.page).toHaveURL(new RegExp(`/dashboard${po.route}$`));
});

When('I open {string} from the "Create new" menu', async function (this: CommonWorld, what: 'Job' | 'Client') {
  await this.pages.shell.createNew(what);
});

// ---------- list pages ----------
type SearchablePage = BasePage & { search(term: string): Promise<void> };

When('I search the {string} list for a term that matches nothing', async function (this: CommonWorld, name: string) {
  await (this.pageByName(name) as SearchablePage).search(NO_MATCH_SEARCH);
});

Then('the {string} list should show no results', async function (this: CommonWorld, name: string) {
  const rows = this.pageByName(name).tableRows;
  await expect(rows).toHaveCount(1, { timeout: TIMEOUT.network });
  await expect(rows.first()).toHaveText(MESSAGES.noResults);
});

Then('the {string} table should show the columns {string}', async function (this: CommonWorld, name: string, cols: string) {
  const headers = await this.pageByName(name).tableHeaders();
  const missing = cols.split(',').map((s) => s.trim()).filter((c) => !headers.includes(c));
  expect(missing, `columns shown: ${headers.join(', ')}`).toEqual([]);
});

// ---------- UI integrity ----------
async function integrityFor(world: CommonWorld, pageName: string, opts: { elements?: boolean; text?: boolean } = { elements: true, text: true }) {
  const po = world.pageByName(pageName);
  const shell = world.pages.shell;
  const issues: IntegrityIssue[] = [];
  const integrity = world.integrity;
  if (opts.elements) {
    issues.push(...(await integrity.checkElements(po.name, po.integrityElements(), po.smart)));
    if (po.name !== 'Login') issues.push(...(await integrity.checkElements(shell.name, shell.integrityElements(), shell.smart)));
  }
  if (opts.text) issues.push(...(await integrity.checkTextSignature(po.name, 'main main, body')));
  return issues;
}

function assertNoBlocking(world: CommonWorld, issues: IntegrityIssue[], blocking: IntegrityIssue['severity'][] = ['critical', 'major']) {
  if (issues.length) world.attach(UiIntegrity.format(issues), 'text/plain');
  const bad = issues.filter((i) => blocking.includes(i.severity));
  expect(bad, `UI integrity problems:\n${UiIntegrity.format(bad)}`).toEqual([]);
}

Then('the {string} page UI should be intact', async function (this: CommonWorld, pageName: string) {
  assertNoBlocking(this, await integrityFor(this, pageName));
});

Then('all inputs and buttons on the {string} page should be functional', async function (this: CommonWorld, pageName: string) {
  assertNoBlocking(this, await integrityFor(this, pageName, { elements: true }), ['critical']);
});

Then('the visible text on the {string} page should match the baseline', async function (this: CommonWorld, pageName: string) {
  assertNoBlocking(this, await integrityFor(this, pageName, { text: true }), ['major']);
});

Then('the brand logo should be intact', async function (this: CommonWorld) {
  const shell = this.pages.shell;
  const issues = await this.integrity.checkElements(shell.name, [shell.el.brandLogo], shell.smart);
  assertNoBlocking(this, issues);
});

Then('the page should satisfy requirement {string}', async function (this: CommonWorld, requirement: string) {
  const report = await new RequirementVerifier(this.page).verifyFile(requirement);
  this.attach(RequirementVerifier.format(report), 'text/plain');
  this.memory.upsertNode(`req:${requirement}`, 'requirement', { passed: report.passed, failed: report.failed.length, lastRunAt: new Date().toISOString() }, requirement);
  this.memory.addEdge(this.scenarioId, `req:${requirement}`, 'VERIFIED', { passed: report.passed });
  expect(report.failed.map((f) => `${f.item.raw} → ${f.reason}`)).toEqual([]);
});

// ---------- backend health behind the UI ----------
Then('no backend errors should have occurred', async function (this: CommonWorld) {
  const errors = this.network.errors();
  expect(errors, JSON.stringify(errors, null, 2)).toEqual([]);
});

Then('a success message {string} should be shown', async function (this: CommonWorld, text: string) {
  await this.pages.shell.expectToast(new RegExp(text, 'i'));
});
