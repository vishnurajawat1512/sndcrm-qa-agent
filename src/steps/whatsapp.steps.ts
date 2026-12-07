/**
 * WhatsApp module (SCRUM-437). Sending goes to real phones, so scenarios that send are tagged
 * @whatsapp-live and run only when WA_TEST_NUMBER (a number the team controls, E.164) is set.
 * Everything else reads existing chats, the composer and the WHAPI endpoints.
 */
import { Before, Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { ENV, type IsolationTenantKey } from '../../config/env';
import type { CommonWorld } from '../support/commonWorld';
import { TIMEOUT } from '../support/constants';

const WA_TEST_NUMBER = process.env.WA_TEST_NUMBER;
Before({ tags: '@whatsapp-live' }, function () {
  if (!WA_TEST_NUMBER) return 'skipped';
});

const chatList = (w: CommonWorld) => w.page.locator('main').last().getByRole('button').filter({ hasText: /\((Technician|Client|External)\)/ });

async function whapi(w: CommonWorld, path: string, tenant: IsolationTenantKey, headerTenant: IsolationTenantKey = tenant) {
  const api = await w.api('dispatch');
  const s = (api.client as any).session as { accessToken: string };
  const fid = ENV.isolationTenants[tenant].id;
  const r = await fetch(`${ENV.apiUrl}${path.replace('{fid}', fid)}`, { headers: { authorization: `Bearer ${s.accessToken}`, 'x-franchisee-id': ENV.isolationTenants[headerTenant].id } });
  let body: any = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  return { status: r.status, body };
}
const maskToken = (b: any) => JSON.parse(JSON.stringify(b ?? {}).replace(/"authToken":"([^"]{4})[^"]*([^"]{4})"/g, '"authToken":"$1…$2"'));

When('I open Messaging', async function (this: CommonWorld) {
  await this.page.goto(`${ENV.baseUrl}/${this.franchiseeId}/dashboard/messaging`, { waitUntil: 'domcontentloaded' });
  await expect(chatList(this).first()).toBeVisible({ timeout: TIMEOUT.network });
  // WhatsApp chats (/api/whatsapp/chats) are merged into the list after the CRM chats load.
  await this.network.waitForIdle(this.page);
  await this.page.waitForTimeout(5000);
});

When('I open the WhatsApp chat {string}', async function (this: CommonWorld, name: string) {
  await chatList(this).filter({ hasText: name }).first().click();
  await expect(this.page.getByPlaceholder(/Type your message here/)).toBeVisible({ timeout: TIMEOUT.network });
  await this.page.waitForTimeout(1500);
});

// ------------------------------------------------------------------ chat list

Then('no chat in the list should be named by a raw WhatsApp ID', async function (this: CommonWorld) {
  const names = (await chatList(this).allInnerTexts()).map((t) => t.split(/\(Technician\)|\(Client\)|\(External\)/)[0].replace(/\s+/g, ' ').trim());
  const raw = names.filter((n) => /@(s\.whatsapp\.net|g\.us|c\.us|broadcast)/.test(n));
  this.attach(`${names.length} chats; raw IDs:\n${raw.join('\n')}`, 'text/plain');
  expect(raw, 'chats shown as raw WhatsApp IDs instead of a contact name or formatted number').toEqual([]);
});

Then('no chat preview should show a raw message type instead of text', async function (this: CommonWorld) {
  const rows = await chatList(this).allInnerTexts();
  const bad = rows.filter((t) => /\n\s*(hsm|image|video|audio|document|ptt|sticker|vcard|location)\s*$/i.test(t)).map((t) => t.replace(/\s+/g, ' '));
  this.attach(bad.join('\n') || 'none', 'text/plain');
  expect(bad, 'previews showing the WhatsApp message type (e.g. "hsm") instead of the text').toEqual([]);
});

// ------------------------------------------------------------------ composer and media

Then('the composer should accept image, video, audio and PDF attachments', async function (this: CommonWorld) {
  const accept = (await this.page.locator('main input[type=file]').last().getAttribute('accept')) ?? '';
  this.attach(accept, 'text/plain');
  for (const t of ['image/jpeg', 'image/png', 'video/mp4', 'audio/mpeg', 'application/pdf']) expect(accept, `accepts ${t}`).toContain(t);
});

Then('media messages in the chat should show a preview or a download link', async function (this: CommonWorld) {
  const main = this.page.locator('main').last();
  const imgs = await main.locator('img').evaluateAll((es) => es.filter((e) => !/avatar|profile|logo/i.test(e.className + (e.getAttribute('alt') ?? ''))).map((e) => ({ src: (e as HTMLImageElement).src.slice(0, 60), ok: (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0 })));
  const media = await main.locator('video, audio, a[download], a[href*=".pdf"], button:has-text("Download"), [aria-label*=ownload]').count();
  this.attach(JSON.stringify({ images: imgs, otherMedia: media }, null, 2), 'application/json');
  expect(imgs.length + media, 'media shown in the chat').toBeGreaterThan(0);
  expect(imgs.filter((i) => !i.ok), 'images that failed to load').toEqual([]);
});

// ------------------------------------------------------------------ message actions

Then('a sent message should offer Delete, or explain why it can no longer be deleted', async function (this: CommonWorld) {
  const main = this.page.locator('main').last();
  const bubble = main.locator('button[title="Copy message"]').last().locator('xpath=ancestor::div[2]');
  await bubble.hover();
  await bubble.click({ button: 'right' }).catch(() => undefined);
  await this.page.waitForTimeout(800);
  const actions = [
    ...(await bubble.locator('button').evaluateAll((es) => es.map((e) => e.getAttribute('title') || e.getAttribute('aria-label') || (e as HTMLElement).innerText.trim()))),
    ...(await this.page.getByRole('menuitem').allInnerTexts()),
  ].filter(Boolean);
  const tooltip = await this.page.getByText(/can.?t be deleted|cannot delete|delete window|too old to delete/i).count();
  this.attach(`Actions on the message: ${actions.join(' | ')}`, 'text/plain');
  await this.page.keyboard.press('Escape');
  expect(actions.some((a) => /delete/i.test(a)) || tooltip > 0, 'SCRUM-437: delete within the WhatsApp window, explanation outside it').toBe(true);
});

Then('every sent message should show its delivery status', async function (this: CommonWorld) {
  const main = this.page.locator('main').last();
  const sent = main.locator('button[title="Copy message"]').locator('xpath=ancestor::div[2]');
  const n = await sent.count();
  const statuses = await sent.evaluateAll((es) =>
    es.map((e) => {
      for (let n: Element | null = e, i = 0; n && i < 4; n = n.parentElement, i++) {
        const m = n.innerHTML.match(/lucide-(check-check|check|clock|alert-circle|x-circle)\b/);
        if (m) return m[1];
      }
      return 'none';
    }),
  );
  this.attach(`${n} sent messages: ${statuses.join(', ')}`, 'text/plain');
  expect(n).toBeGreaterThan(0);
  expect(statuses.filter((s) => s === 'none'), 'sent messages without a status icon').toEqual([]);
});

// ------------------------------------------------------------------ templates

Then('the quick reply templates should be listed', async function (this: CommonWorld) {
  await this.page.getByRole('button', { name: 'More replies' }).click();
  const pop = this.page.locator('[role=dialog], [data-radix-popper-content-wrapper]').filter({ hasText: 'Quick reply' }).last();
  await expect(pop).toBeVisible({ timeout: TIMEOUT.visible });
  const text = (await pop.innerText()).replace(/\s+/g, ' ');
  this.attach(text, 'text/plain');
  (this.data as any).templates = text;
  for (const t of ['Price inquiry', 'Reschedule', 'Scheduling inquiry']) expect(text).toContain(t);
});

Then('templates should be creatable and editable from Messaging', async function (this: CommonWorld) {
  const pop = this.page.locator('[role=dialog], [data-radix-popper-content-wrapper]').filter({ hasText: 'Quick reply' }).last();
  const controls = (await pop.locator('button, a').evaluateAll((es) => es.map((e) => e.getAttribute('aria-label') || (e as HTMLElement).innerText.trim()))).filter(Boolean);
  await this.page.keyboard.press('Escape');
  this.attach(`Controls in the template list: ${controls.join(' | ') || 'none'}`, 'text/plain');
  expect(controls.filter((c) => /new|add|create|edit|manage/i.test(c)), 'SCRUM-437: "Templates: create, edit and use"').not.toEqual([]);
});

Then('the templates should use the CRM\'s own merge tags', async function (this: CommonWorld) {
  const text: string = (this.data as any).templates;
  const tags = text.match(/\{\{[^}]+\}\}/g) ?? [];
  this.attach(tags.join(', '), 'text/plain');
  expect(tags.filter((t) => /workiz/i.test(t)), 'merge tags named after another product').toEqual([]);
});

// ------------------------------------------------------------------ channels per franchisee (SCRUM-426)

Then('each isolation franchisee should have its own WHAPI channel', async function (this: CommonWorld) {
  const a = await whapi(this, '/api/whatsapp/credentials/{fid}', 'A');
  const b = await whapi(this, '/api/whatsapp/credentials/{fid}', 'B', 'B');
  this.attach(JSON.stringify({ A: { status: a.status, channel: a.body.credentials?.whapiChannelId }, B: { status: b.status, channel: b.body.credentials?.whapiChannelId } }, null, 2), 'application/json');
  expect(a.body.credentials?.whapiChannelId).toBeTruthy();
  expect(b.body.credentials?.whapiChannelId).toBeTruthy();
  expect(a.body.credentials.whapiChannelId).not.toBe(b.body.credentials.whapiChannelId);
});

Then("a user working in franchisee {string} should not get franchisee {string}'s WhatsApp credentials", async function (this: CommonWorld, own: IsolationTenantKey, other: IsolationTenantKey) {
  const r = await whapi(this, '/api/whatsapp/credentials/{fid}', other, own);
  this.attach(JSON.stringify({ status: r.status, body: maskToken(r.body) }, null, 2), 'application/json');
  expect(r.status, 'cross-franchisee credentials request').toBeGreaterThanOrEqual(400);
  expect(r.body?.credentials).toBeFalsy();
});

Then('the WhatsApp credentials API should not return the WHAPI auth token to a franchisee user', async function (this: CommonWorld) {
  const r = await whapi(this, '/api/whatsapp/credentials/{fid}', 'A');
  const token: string | undefined = r.body?.credentials?.authToken;
  const masked = !token || /[•*]/.test(token) || token.length < 12;
  this.attach(JSON.stringify({ status: r.status, role: 'Dispatcher', authToken: token ? (masked ? token : `full ${token.length}-character token returned (not shown)`) : 'absent' }, null, 2), 'application/json');
  expect(masked, 'full WHAPI auth token returned to a Dispatcher').toBe(true);
});

Then("franchisee {string}'s WhatsApp channel should be connected", async function (this: CommonWorld, tenant: IsolationTenantKey) {
  const health = await whapi(this, '/api/whatsapp/health', tenant);
  const chats = await whapi(this, '/api/whatsapp/chats', tenant);
  this.attach(JSON.stringify({ health: { status: health.status, message: health.body?.message, state: health.body?.status }, chats: { status: chats.status, message: chats.body?.message } }, null, 2), 'application/json');
  expect(health.status, `WHAPI health for ${tenant}`).toBe(200);
  expect(chats.status, `WHAPI chats for ${tenant}`).toBe(200);
});

// ------------------------------------------------------------------ @whatsapp-live (WA_TEST_NUMBER)

Given('a second session has the WhatsApp test chat open', async function (this: CommonWorld) {
  const ctx2 = await this.context.browser()!.newContext({ storageState: await this.context.storageState(), viewport: { width: 1440, height: 900 } });
  const page2 = await ctx2.newPage();
  await page2.goto(`${ENV.baseUrl}/${this.franchiseeId}/dashboard/messaging/${encodeURIComponent(WA_TEST_NUMBER!)}`, { waitUntil: 'domcontentloaded' });
  await expect(page2.getByPlaceholder(/Type your message here/)).toBeVisible({ timeout: TIMEOUT.network });
  (this.data as any).page2 = page2;
});

When('I send a unique WhatsApp text to the test number', async function (this: CommonWorld) {
  await this.page.goto(`${ENV.baseUrl}/${this.franchiseeId}/dashboard/messaging/${encodeURIComponent(WA_TEST_NUMBER!)}`, { waitUntil: 'domcontentloaded' });
  const text = `QA SCRUM-437 ${new Date().toISOString()}`;
  (this.data as any).waText = text;
  await this.page.getByPlaceholder(/Type your message here/).fill(text);
  await this.page.getByRole('button', { name: 'Send Text' }).click();
  await expect(this.page.getByText(text)).toBeVisible({ timeout: TIMEOUT.network });
});

Then('the other session should show the message within {int} seconds without a refresh', async function (this: CommonWorld, seconds: number) {
  const page2 = (this.data as any).page2;
  await expect(page2.getByText((this.data as any).waText)).toBeVisible({ timeout: seconds * 1000 });
});

Then('the message should reach {string} status', { timeout: 120_000 }, async function (this: CommonWorld, status: 'sent' | 'delivered') {
  const icon = status === 'sent' ? /lucide-check(?!-check)|lucide-check-check/ : /lucide-check-check/;
  const bubble = this.page.getByText((this.data as any).waText).locator('xpath=ancestor::div[3]');
  await expect.poll(async () => icon.test(await bubble.innerHTML()), { timeout: 90_000 }).toBe(true);
});
