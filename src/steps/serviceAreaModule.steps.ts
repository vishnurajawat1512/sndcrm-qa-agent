/**
 * Service Area module (SCRUM-438): edit, colour (SCRUM-296) and where it shows (SCRUM-297),
 * delete, list search / sort / status / export, phone numbers per area and ZIP-based selection
 * on Book Job. Builds on "a service area exists for zip …" (serviceArea.steps.ts).
 */
import { Then, When, Given } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { ENV } from '../../config/env';
import type { CommonWorld } from '../support/commonWorld';
import { TIMEOUT } from '../support/constants';
import { COLOR_HEX } from '../support/payloadBuilder';

const hexToRgb = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
const colorHex = (name: string) => COLOR_HEX[name] ?? name;
const extra = new WeakMap<CommonWorld, Record<string, any>>();
const x = (w: CommonWorld) => (extra.has(w) ? extra.get(w)! : (extra.set(w, {}), extra.get(w)!));

async function areaById(w: CommonWorld, id: string) {
  const api = await w.api('admin');
  const r: any = await api.client.query('getServiceAreaById', { serviceAreaId: id }, { select: 'success message serviceArea { serviceAreaId name color isActive zipcodes { postal_code } }' });
  return r.serviceArea ?? r;
}

Given('the service area colour is {string}', async function (this: CommonWorld, color: string) {
  const api = await this.api('admin');
  await api.client.mutate('updateServiceArea', { serviceAreaId: this.data.serviceArea!.id, input: { color: colorHex(color) } }, { select: 'success message serviceArea { serviceAreaId color }' });
  x(this).color = colorHex(color);
});

// ------------------------------------------------------------------ edit + colour

When('I open the service area for editing', async function (this: CommonWorld) {
  await this.pages.serviceAreas.open();
  await this.pages.serviceAreas.openEdit(this.data.serviceArea!.name);
});

When('I rename it, choose the colour {string} and update it', async function (this: CommonWorld, color: string) {
  const form = this.pages.serviceAreaForm;
  const newName = `${this.data.serviceArea!.name} Edited`;
  await form.setName(newName);
  await form.chooseColor(color);
  // The swatch's own colour is what should be saved (the UI palette, not our hex table).
  const swatch = await form.colorButton(color).evaluate((e) => {
    const find = (el: Element): string | undefined => {
      const bg = getComputedStyle(el).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
      for (const c of Array.from(el.children)) { const r = find(c); if (r) return r; }
      return undefined;
    };
    return find(e) ?? '';
  });
  x(this).swatchRgb = swatch;
  x(this).renamed = newName;
  x(this).color = colorHex(color);
  await this.page.getByRole('button', { name: 'Update Service Area' }).click();
  await this.network.waitForIdle(this.page);
  await expect(this.page).not.toHaveURL(/\/service-areas\/[0-9a-f-]{36}$/, { timeout: TIMEOUT.save }).catch(() => undefined);
});

Then('the service area should be saved with the new name and colour', async function (this: CommonWorld) {
  const a = await areaById(this, this.data.serviceArea!.id!);
  this.attach(JSON.stringify(a, null, 2), 'application/json');
  expect(a.name).toBe(x(this).renamed);
  this.attach(`Swatch colour: ${x(this).swatchRgb}; saved: ${a.color} (${hexToRgb(a.color)})`, 'text/plain');
  expect(hexToRgb(a.color), 'saved colour = the colour of the chosen swatch').toBe(x(this).swatchRgb);
  this.data.serviceArea!.name = a.name;
});

Then('reopening it should show the colour {string} selected', async function (this: CommonWorld, color: string) {
  await this.pages.serviceAreas.open();
  await this.pages.serviceAreas.openEdit(this.data.serviceArea!.name);
  const btn = this.page.getByRole('button', { name: color, exact: true });
  const state = await btn.evaluate((e) => ({ pressed: e.getAttribute('aria-pressed'), checked: e.getAttribute('aria-checked'), state: e.getAttribute('data-state'), cls: e.className, html: e.innerHTML.slice(0, 200) }));
  this.attach(JSON.stringify(state), 'application/json');
  const selected = state.pressed === 'true' || state.checked === 'true' || state.state === 'on' || /ring|selected|border-(black|gray-9|primary)|scale/.test(state.cls) || /check/i.test(state.html);
  expect(selected, `"${color}" shown as the selected colour`).toBe(true);
});

// ------------------------------------------------------------------ delete

Then('the service area should offer a delete action', async function (this: CommonWorld) {
  await this.pages.serviceAreas.open();
  const listActions = await this.pages.serviceAreas.rowActions(this.data.serviceArea!.name);
  await this.pages.serviceAreas.openEdit(this.data.serviceArea!.name);
  const editButtons = (await this.page.locator('main').getByRole('button').allInnerTexts()).map((b) => b.trim()).filter((b) => b.length > 1);
  this.attach(`List row actions: ${listActions.join(' | ')}\nEdit page buttons: ${editButtons.join(' | ')}`, 'text/plain');
  const del = [...listActions, ...editButtons].filter((b) => /delete|remove service area/i.test(b));
  expect(del, 'SCRUM-438: "Create, edit and delete a service area"').not.toEqual([]);
});

// ------------------------------------------------------------------ list

Then('sorting the service areas by {string} should order the list ascending, then descending', async function (this: CommonWorld, header: string) {
  const list = this.pages.serviceAreas;
  await list.open();
  const cmp = (a: string, b: string) => (header === 'Created At' ? new Date(a).getTime() - new Date(b).getTime() : a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
  for (const dir of ['Asc', 'Desc'] as const) {
    await list.sortBy(header, dir);
    const values = (await list.column(header)).map((v) => v.trim());
    this.attach(`${dir}: ${values.join(' | ')}`, 'text/plain');
    const sorted = [...values].sort(cmp);
    if (dir === 'Desc') sorted.reverse();
    expect(values, `${header} ${dir}`).toEqual(sorted);
  }
});

Then('filtering the service areas by status {string} should list only {string} areas', async function (this: CommonWorld, option: 'Enabled' | 'Disabled', state: 'enabled' | 'disabled') {
  const list = this.pages.serviceAreas;
  await list.open();
  await list.filterStatus(option);
  const switches = this.page.locator('main table tbody tr').getByRole('switch');
  const states = await switches.evaluateAll((es) => es.map((e) => e.getAttribute('aria-checked')));
  this.attach(`${states.length} rows: ${states.join(',')}`, 'text/plain');
  expect(states.length).toBeGreaterThan(0);
  expect(states.filter((s) => s !== String(state === 'enabled'))).toEqual([]);
});

Then('exporting the service areas should download a CSV that includes the service area', async function (this: CommonWorld) {
  await this.pages.serviceAreas.open();
  const dl = this.page.waitForEvent('download', { timeout: TIMEOUT.network });
  await this.page.getByRole('button', { name: 'Export CSV' }).click();
  // Some exports open a dialog first.
  const confirm = this.page.locator('[role=dialog]:visible').getByRole('button', { name: /export|download/i }).last();
  if (await confirm.isVisible({ timeout: 2000 }).catch(() => false)) await confirm.click();
  const download = await dl.catch(() => undefined);
  expect(download, 'a file download after Export CSV').toBeTruthy();
  const file = path.join(ENV.paths.reports, 'downloads', download!.suggestedFilename());
  await download!.saveAs(file);
  const text = fs.readFileSync(file, 'utf8');
  this.attach(text.split(/\r?\n/).slice(0, 3).join('\n'), 'text/plain');
  expect(text).toContain(this.data.serviceArea!.name);
});

// ------------------------------------------------------------------ colour on schedule and dashboard (SCRUM-297)

Then('the job card on the schedule should use the service area colour', async function (this: CommonWorld) {
  const job = this.data.job!;
  const schedule = this.pages.schedule;
  await schedule.open();
  await schedule.setView('Week');
  await schedule.stepFromToday(0);
  const card = await schedule.findJob(job.number!, 2);
  expect(card, `job #${job.number} on the schedule`).toBeTruthy();
  const rgb = hexToRgb(x(this).color);
  const styles = await card!.evaluate((el) => {
    const out: string[] = [];
    let e: Element | null = el;
    for (let i = 0; e && i < 4; i++, e = e.parentElement) {
      const cs = getComputedStyle(e);
      out.push(`${cs.backgroundColor} | ${cs.borderLeftColor} | ${cs.borderColor} | ${(e as HTMLElement).getAttribute('style') ?? ''}`);
    }
    return out;
  });
  this.attach(`expected ${x(this).color} (${rgb})\n${styles.join('\n')}`, 'text/plain');
  expect(styles.join(' '), 'service area colour on the schedule job block').toContain(rgb);
});

Then('the dashboard should show the service area in its colour', async function (this: CommonWorld) {
  await this.page.goto(`${ENV.baseUrl}/${this.franchiseeId}/dashboard`, { waitUntil: 'domcontentloaded' });
  await this.pages.shell.waitForReady();
  // The new job is open, so count jobs by when they were created rather than closed.
  const basis = this.page.locator('main').last().getByRole('combobox').filter({ hasText: /^By Time/ }).first();
  await basis.click();
  await this.page.getByRole('option', { name: 'By Time Created', exact: true }).click();
  await this.network.waitForIdle(this.page);
  for (const card of ['Area Performance', 'Jobs Map']) {
    await this.page.getByText(card, { exact: true }).first().scrollIntoViewIfNeeded().catch(() => undefined);
    await this.page.waitForTimeout(2500);
  }
  await this.page.getByText('Area Performance', { exact: true }).first().locator('xpath=ancestor::*[4]').screenshot({ path: `${ENV.paths.reports}/screenshots/dashboard-area-performance.png` }).catch(() => undefined);
  const rgb = hexToRgb(x(this).color);
  const hex = String(x(this).color).toLowerCase();
  const hits = await this.page.locator('main').last().evaluate(
    (root, [rgb, hex]) => {
      const found: string[] = [];
      root.querySelectorAll('*').forEach((e) => {
        const cs = getComputedStyle(e);
        const attrs = `${e.getAttribute('fill') ?? ''} ${e.getAttribute('stroke') ?? ''} ${e.getAttribute('style') ?? ''}`.toLowerCase();
        if (cs.backgroundColor === rgb || cs.fill === rgb || cs.borderLeftColor === rgb || attrs.includes(hex)) found.push(`${e.tagName} ${(e as HTMLElement).innerText?.slice(0, 40) ?? ''}`);
      });
      return found.slice(0, 10);
    },
    [rgb, hex],
  );
  this.attach(`Elements in ${hex}: ${hits.join(' | ') || 'none'}`, 'text/plain');
  expect(hits.length, `service area colour ${hex} used on the dashboard (Area Performance / Jobs Map)`).toBeGreaterThan(0);
});

// ------------------------------------------------------------------ phone numbers per area

When('I assign the first purchased phone number to the service area and save the assignments', async function (this: CommonWorld) {
  const main = this.page.locator('main');
  const select = main.getByText('Assign phone numbers').first();
  await select.click();
  const option = this.page.getByRole('option').first();
  await expect(option, 'purchased numbers offered for the area').toBeVisible({ timeout: TIMEOUT.visible });
  const number = (await option.innerText()).trim();
  await option.click();
  await this.page.keyboard.press('Escape');
  await main.getByRole('button', { name: 'Save assignments' }).click();
  await this.network.waitForIdle(this.page);
  x(this).phone = number;
  this.attach(`Assigned ${number}`, 'text/plain');
});

Then('the API should list that number for the service area', async function (this: CommonWorld) {
  const api = await this.api('admin');
  const r: any = await api.client.query('listProvisionedPhoneNumbersForServiceArea', { serviceAreaId: this.data.serviceArea!.id }, { depth: 2, allowFailure: true });
  const list = JSON.stringify(r);
  this.attach(list.slice(0, 1500), 'application/json');
  const digits = String(x(this).phone).replace(/\D/g, '').slice(-10);
  expect(list.replace(/\D/g, ''), `number ${x(this).phone} assigned to the area`).toContain(digits);
  const items: any[] = r?.items ?? [];
  const hit = items.find((i) => JSON.stringify(i).replace(/\D/g, '').includes(digits));
  x(this).phoneId = hit?.provisionedPhoneNumberId ?? hit?.id;
});

Then('I unassign the number from the service area', async function (this: CommonWorld) {
  const id = x(this).phoneId;
  if (!id) return;
  const api = await this.api('admin');
  await api.client.mutate('unassignProvisionedPhoneNumberFromServiceArea', { provisionedPhoneNumberId: id, serviceAreaId: this.data.serviceArea!.id }, { allowFailure: true });
});

// ------------------------------------------------------------------ Book Job picks the area from the ZIP

When('I enter a new client at an address in ZIP {string} on the job form', async function (this: CommonWorld, _zip: string) {
  const api = await this.api();
  const phone = await this.utils.uniquePhone((p) => api.isPhoneUnused(p));
  const job = this.builder.job().with({ client: this.builder.client().with({ phone }).build() }).build();
  this.data.job = job;
  await this.pages.jobForm.fillNewClient(job);
  await this.page.keyboard.press('Escape');
  await this.network.waitForIdle(this.page);
  await this.page.waitForTimeout(2500);
});

Then('the job form should offer only the service areas that cover ZIP {string}, choosing it when there is one', async function (this: CommonWorld, zip: string) {
  const api = await this.api();
  const r: any = await api.client.query('getServiceAreasByPostalCode', { franchiseeId: api.franchiseeId, postalCode: zip }, { select: 'success message serviceAreas { serviceAreaId name isActive }' });
  const covering = ((r?.serviceAreas ?? r?.getServiceAreasByPostalCode?.serviceAreas ?? []) as any[]).filter((a) => a.isActive).map((a) => a.name).sort();
  const field = this.page.getByPlaceholder('Search and select service location...');
  await field.scrollIntoViewIfNeeded();
  const selected = (await field.inputValue()).trim();
  await field.click();
  await this.page.waitForTimeout(1200);
  const offered = (await this.page.getByRole('option').allInnerTexts()).map((o) => o.trim()).filter(Boolean).sort();
  await this.page.keyboard.press('Escape');
  this.attach(`Selected: "${selected}"\nCovering ${zip} (API): ${covering.join(', ')}\nOffered (${offered.length}): ${offered.slice(0, 30).join(', ')}`, 'text/plain');
  expect(covering.length, `active service areas covering ${zip}`).toBeGreaterThan(0);
  if (covering.length === 1) expect(selected, 'the only matching area chosen automatically').toBe(covering[0]);
  expect(offered, `Service Location offers only the areas covering ${zip}`).toEqual(covering);
});
