/**
 * SMS two-factor authentication (SCRUM-290 / SCRUM-441, feature SCRUM-282).
 *
 * Safe by default: no step sends a code unless the scenario is tagged @otp, and @otp steps only run
 * with a person at the keyboard (HEADLESS=false OTP_MODE=manual) because the code goes to a real
 * phone. Every other scenario opens and cancels dialogs and asserts that no code was requested.
 */
import { Before, Given, Then, When } from '@cucumber/cucumber';
import { expect, type Request } from '@playwright/test';
import { credentials, ENV, type Role } from '../../config/env';
import type { CommonWorld } from '../support/commonWorld';
import { TIMEOUT } from '../support/constants';
import type { TwoFactorDialog } from '../pages/twoFactor/TwoFactorPage';

const MFA_PATH = /\/api\/auth\/(mfa|login\/2fa)\//;
const mfaRequests = new WeakMap<CommonWorld, string[]>();
const humanOtp = () => process.env.OTP_MODE === 'manual' && process.env.HEADLESS === 'false';

function trackMfa(world: CommonWorld) {
  if (mfaRequests.has(world)) return mfaRequests.get(world)!;
  const list: string[] = [];
  mfaRequests.set(world, list);
  world.page.on('request', (r: Request) => {
    if (MFA_PATH.test(r.url())) list.push(`${r.method()} ${new URL(r.url()).pathname}`);
  });
  return list;
}

Before({ tags: '@2fa' }, function (this: CommonWorld) {
  if (this.page) trackMfa(this);
});

Before({ tags: '@otp' }, function (this: CommonWorld) {
  if (!humanOtp()) return 'skipped';
});

const dialogKind = (s: string): TwoFactorDialog => (/change/i.test(s) ? 'change phone' : /disable|turn off/i.test(s) ? 'disable' : 'enable');
const roleLabel: Record<Role, string> = { admin: 'Admin', dispatch: 'Dispatcher', manager: 'Manager' };

async function mfaStatus(world: CommonWorld, role: Role) {
  const api = await world.api(role);
  const s = (api.client as any).session as { accessToken: string; franchiseeId?: string };
  const res = await fetch(`${ENV.apiUrl}/api/auth/mfa/status`, {
    headers: { authorization: `Bearer ${s.accessToken}`, ...(s.franchiseeId ? { 'x-franchisee-id': s.franchiseeId } : {}) },
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, any> };
}

// ------------------------------------------------------------------ banner and profile menu

Then('the dashboard should show the 2FA banner with an {string} link', async function (this: CommonWorld, label: string) {
  const tf = this.pages.twoFactor;
  await expect(tf.bannerLocator, 'the "Protect your account with SMS 2FA" banner on the dashboard').toBeVisible({ timeout: TIMEOUT.visible });
  const text = await tf.bannerText();
  this.attach(`Banner: ${text}`, 'text/plain');
  expect(text).toContain(label);
});

Then('the dashboard should not show the 2FA banner', async function (this: CommonWorld) {
  await this.page.waitForTimeout(2000); // the banner loads with the rest of the dashboard
  expect(await this.pages.twoFactor.bannerVisible(), '2FA banner shown to a user who already has 2FA on').toBe(false);
});

When('I click {string} on the 2FA banner', async function (this: CommonWorld, _label: string) {
  trackMfa(this);
  await this.pages.twoFactor.openFromBanner();
});

When('I dismiss the 2FA banner', async function (this: CommonWorld) {
  await this.pages.twoFactor.dismissBanner();
});

Then('after reloading the dashboard the 2FA banner should be {string}', async function (this: CommonWorld, state: 'shown' | 'hidden') {
  await this.page.reload({ waitUntil: 'domcontentloaded' });
  await this.pages.shell.waitForReady();
  await this.page.waitForTimeout(2500);
  const visible = await this.pages.twoFactor.bannerVisible();
  this.attach(`After reload the banner is ${visible ? 'shown again' : 'still hidden'}.`, 'text/plain');
  expect(visible ? 'shown' : 'hidden').toBe(state);
});

Then('my profile menu should offer {string}', async function (this: CommonWorld, item: string) {
  const items = await this.pages.twoFactor.profileMenuItems();
  this.attach(`Profile menu: ${items.join(' | ')}`, 'text/plain');
  expect(items).toContain(item);
});

Then('my profile menu should not offer {string}', async function (this: CommonWorld, item: string) {
  const items = await this.pages.twoFactor.profileMenuItems();
  this.attach(`Profile menu: ${items.join(' | ')}`, 'text/plain');
  expect(items).not.toContain(item);
});

When('I choose {string} in my profile menu', async function (this: CommonWorld, _item: string) {
  trackMfa(this);
  await this.pages.twoFactor.openFromProfileMenu();
});

// ------------------------------------------------------------------ dialogs

Then('the 2FA enrolment dialog should ask for the country code and phone number, prefilled with my registered phone', async function (this: CommonWorld) {
  const d = await this.pages.twoFactor.describeDialog('enable');
  this.attach(`Dialog: ${d.text.replace(/\d(?=\d{4})/g, '•')}`, 'text/plain');
  expect(d.text).toMatch(/text a verification code/i);
  expect(d.text).toContain('Country code');
  expect(d.text).toContain('Phone number');
  const [code, phone] = d.inputs;
  expect(code?.value, 'country code prefilled').toMatch(/^\+\d+/);
  const status = await mfaStatus(this, this.role);
  const last4 = String(status.body.phoneHint ?? status.body.phone ?? '').replace(/\D/g, '').slice(-4);
  expect(phone?.value.replace(/\D/g, '').slice(-4), 'phone number prefilled with the registered phone').toBe(last4);
});

Then('the 2FA dialog should offer {string} and {string}', async function (this: CommonWorld, a: string, b: string) {
  const d = await this.pages.twoFactor.describeDialog('enable');
  expect(d.buttons).toEqual(expect.arrayContaining([a, b]));
});

Then('the {string} 2FA dialog should offer {string} and {string}', async function (this: CommonWorld, kind: string, a: string, b: string) {
  const d = await this.pages.twoFactor.describeDialog(dialogKind(kind));
  expect(d.buttons).toEqual(expect.arrayContaining([a, b]));
});

When('I cancel the {string} 2FA dialog', async function (this: CommonWorld, kind: string) {
  await this.pages.twoFactor.cancelDialog(dialogKind(kind));
});

Then('no 2FA code should have been requested', async function (this: CommonWorld) {
  const sent = trackMfa(this).filter((r) => /enroll\/start|resend|change|disable|send/i.test(r));
  expect(sent, 'requests that would text a code').toEqual([]);
});

When('I clear the phone number in the 2FA enrolment dialog and click {string}', async function (this: CommonWorld, button: string) {
  await this.pages.twoFactor.setDialogPhone('');
  const d = await this.pages.twoFactor.dialog('enable');
  const send = d.getByRole('button', { name: button, exact: true });
  if (await send.isEnabled()) await send.click();
  else this.attach(`"${button}" is disabled while the phone number is empty.`, 'text/plain');
  await this.page.waitForTimeout(1500);
});

Then('the 2FA enrolment dialog should stay open and ask for a phone number', async function (this: CommonWorld) {
  const d = await this.pages.twoFactor.dialog('enable');
  const text = (await d.innerText()).replace(/\s+/g, ' ');
  this.attach(`Dialog after submit: ${text}`, 'text/plain');
  const send = d.getByRole('button', { name: 'Send code', exact: true });
  const blocked = !(await send.isEnabled()) || /required|valid|enter.*phone/i.test(text);
  expect(blocked, 'an error or a disabled "Send code" for an empty phone number').toBe(true);
});

Then('the 2FA enrolment dialog should offer a choice of method: {string}', async function (this: CommonWorld, methods: string) {
  const d = await this.pages.twoFactor.describeDialog('enable');
  const missing = methods.split(/,\s*/).filter((m) => !new RegExp(m, 'i').test(d.text));
  this.attach(`Dialog: ${d.text.replace(/\d(?=\d{4})/g, '•')}`, 'text/plain');
  expect(missing, `2FA methods not offered (SCRUM-290: "cover all three methods")`).toEqual([]);
});

// ------------------------------------------------------------------ Teams > member > Security Settings

const memberEmail = (who: string) => (who === 'my own' || who === 'admin' ? credentials('admin').email : credentials(who as Role).email);

When('I open the Teams page of {string}', async function (this: CommonWorld, who: string) {
  trackMfa(this);
  await this.pages.twoFactor.openMember(memberEmail(who));
});

Then('Security Settings should show 2FA {string}', async function (this: CommonWorld, state: string) {
  const s = await this.pages.twoFactor.memberSecurity();
  this.attach(JSON.stringify(s, null, 2), 'application/json');
  expect(s.twoFactor).toBe(state);
});

Then('the phone number should be locked with the message {string}', async function (this: CommonWorld, message: string) {
  const s = await this.pages.twoFactor.memberSecurity();
  expect(s.phoneReadOnly, 'phone field read-only').toBe(true);
  expect(s.lockMessage ?? '').toContain(message);
  const typed = await this.pages.twoFactor.tryTypingPhone('1');
  expect(typed.changed, 'typing into the locked phone field changed it').toBe(false);
});

Then('the phone number should be editable', async function (this: CommonWorld) {
  const s = await this.pages.twoFactor.memberSecurity();
  expect(s.phoneReadOnly).toBe(false);
  expect(s.lockMessage).toBeUndefined();
});

Then('Security Settings should offer {string} and {string}', async function (this: CommonWorld, a: string, b: string) {
  for (const name of [a, b]) await expect(this.page.getByRole('button', { name, exact: true })).toBeVisible();
});

Then('Security Settings should not offer {string}', async function (this: CommonWorld, name: string) {
  await expect(this.page.getByRole('button', { name, exact: true })).toBeHidden();
});

When('I click {string} in Security Settings', async function (this: CommonWorld, label: string) {
  await this.pages.twoFactor.openMemberDialog(dialogKind(label) as Exclude<TwoFactorDialog, 'enable'>);
});

Then('the {string} 2FA dialog should say a code will be texted to the current number first', async function (this: CommonWorld, kind: string) {
  const d = await this.pages.twoFactor.describeDialog(dialogKind(kind));
  this.attach(`Dialog: ${d.text}`, 'text/plain');
  const status = await mfaStatus(this, 'admin');
  const last4 = String(status.body.phoneHint ?? '').replace(/\D/g, '').slice(-4);
  expect(d.text).toMatch(/text a code|text a verification code/i);
  expect(d.text, 'the code goes to the current (old) number').toContain(last4);
  expect(d.inputs.filter((i) => /phone/i.test(i.label)), 'no new-number field before the old number is verified').toEqual([]);
});

// ------------------------------------------------------------------ role access

When('I switch to franchisee {string} as {string}', async function (this: CommonWorld, key: 'A' | 'B', role: string) {
  const t = ENV.isolationTenants;
  const from = key === 'B' ? t.A : t.B;
  const to = key === 'B' ? t.B : t.A;
  await this.pages.shell.switchFranchisee(from.name, roleLabel[from.role], to.name, role, to.id);
  this.franchiseeId = to.id;
});

Then("I should be denied the Teams page and the admin's member page", async function (this: CommonWorld) {
  const admin = await this.api('admin');
  const adminId = ((admin.client as any).session.user?.userId as string) ?? '';
  for (const path of ['/teams', `/teams/${adminId}`]) {
    await this.page.goto(`${ENV.baseUrl}/${this.franchiseeId}/dashboard${path}`, { waitUntil: 'domcontentloaded' });
    await expect(this.page.getByText('Access Denied').first(), `Access Denied on ${path}`).toBeVisible({ timeout: TIMEOUT.network });
    await expect(this.page.locator('main input[name=phone]')).toHaveCount(0);
  }
});

Then('the Security Center should let an admin require 2FA for users', async function (this: CommonWorld) {
  await this.page.goto(`${ENV.baseUrl}/${this.franchiseeId}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
  const card = this.page.getByText('Security Center', { exact: true }).first().locator('xpath=ancestor::*[self::a or self::button or self::div][2]');
  await expect(card).toBeVisible({ timeout: TIMEOUT.network });
  const text = (await card.innerText()).replace(/\s+/g, ' ');
  this.attach(`Security Center card: ${text}`, 'text/plain');
  expect(text, 'Security Center (where a 2FA policy would be set)').not.toMatch(/Coming Soon/i);
});

// ------------------------------------------------------------------ API

Then('the 2FA status API should report 2FA {string} for {string} and never return the full phone number', async function (this: CommonWorld, state: string, role: Role) {
  const { status, body } = await mfaStatus(this, role);
  this.attach(JSON.stringify({ status, body: { ...body, phone: body.phone && String(body.phone).replace(/\d(?=\d{4})/g, '#') } }, null, 2), 'application/json');
  expect(status).toBe(200);
  expect(body.enabled ? 'on' : 'off').toBe(state);
  const digits = Object.entries(body).filter(([k, v]) => /phone/i.test(k) && /\d{5,}/.test(String(v ?? '').replace(/\D(?=\d)/g, '')) && !/•/.test(String(v)));
  expect(digits, 'full phone digits in the 2FA status response').toEqual([]);
});

// ------------------------------------------------------------------ @otp: a person types the code

When('I send the code and type the SMS code I receive', { timeout: 300_000 }, async function (this: CommonWorld) {
  const d = await this.pages.twoFactor.dialog('enable').catch(() => undefined);
  const kind = d ? 'enable' : (await this.page.getByRole('dialog').filter({ hasText: /Change 2FA/ }).count()) ? 'change phone' : 'disable';
  await this.pages.twoFactor.sendCode(kind as TwoFactorDialog);
  console.log('\n>>> A code was texted. Type it in the browser dialog and confirm (waiting up to 4 minutes)…\n');
  await expect(this.page.getByRole('dialog')).toHaveCount(0, { timeout: 240_000 });
});

When('I log out and log in again as {string}', { timeout: 300_000 }, async function (this: CommonWorld, role: Role) {
  await this.context.clearCookies();
  await this.page.evaluate(() => localStorage.clear());
  await this.pages.login.open();
  const { email, password } = credentials(role);
  await this.pages.login.login(email, password);
});

Then('I should be asked for the 6-digit code sent to my phone', async function (this: CommonWorld) {
  await expect(this.page.getByRole('heading', { name: 'Verify your identity' })).toBeVisible({ timeout: TIMEOUT.network });
  const prompt = await this.pages.login.otpPrompt();
  this.attach(prompt, 'text/plain');
  expect(prompt).toMatch(/6-digit code we sent to \+\d+•+\d{4}/);
});

When('I enter a wrong code {int} times', async function (this: CommonWorld, times: number) {
  const messages: string[] = [];
  for (let i = 1; i <= times; i++) {
    await this.pages.login.enterOtp('000000');
    await this.page.waitForTimeout(1500);
    messages.push((await this.page.locator('body').innerText()).match(/(invalid|incorrect|wrong|too many|locked|blocked)[^\n]*/i)?.[0] ?? '(no message)');
  }
  this.attach(messages.map((m, i) => `try ${i + 1}: ${m}`).join('\n'), 'text/plain');
  (this.data as any).otpMessages = messages;
});

Then('each wrong code should be rejected and the last try should block further attempts', async function (this: CommonWorld) {
  const messages: string[] = (this.data as any).otpMessages;
  expect(messages.slice(0, -1).every((m) => /invalid|incorrect|wrong/i.test(m)), messages.join(' | ')).toBe(true);
  expect(messages.at(-1), 'message after the 5th wrong code').toMatch(/too many|locked|blocked|try again later/i);
});

Then('I type the code I receive and land on the dashboard', { timeout: 300_000 }, async function (this: CommonWorld) {
  await this.pages.login.waitForHumanOtp();
  await this.pages.login.expectLoggedIn();
});
