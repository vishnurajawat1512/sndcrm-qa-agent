/**
 * Reports and Dashboard module (SCRUM-439): numbers, Job Statistics vs Dashboard, sort, filters,
 * export on every report, phone / tablet layout (SCRUM-301) and the dashboard colour scheme (SCRUM-298).
 */
import { Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { ENV } from '../../config/env';
import type { CommonWorld } from '../support/commonWorld';
import { TIMEOUT } from '../support/constants';
import type { ReportName } from '../pages/reports/ReportsPage';

const money = (s: string) => Number(String(s).replace(/[^\d.-]/g, '') || 0);

When('I open the {string} report', async function (this: CommonWorld, report: ReportName) {
  await this.pages.reports.openReport(report);
});

When('I set the report date range to {string}', async function (this: CommonWorld, range: string) {
  await this.pages.reports.setDateRange(range);
});

// ------------------------------------------------------------------ numbers

Then('the Job Statistics report should match the dashboard Job Status counts', async function (this: CommonWorld) {
  await this.page.goto(`${ENV.baseUrl}/${this.franchiseeId}/dashboard`, { waitUntil: 'domcontentloaded' });
  await this.pages.shell.waitForReady();
  await this.page.waitForTimeout(3000);
  // The card lists the statuses with counts, or just "No data found" when the range has no jobs (all 0).
  const title = this.page.locator('main').getByText('Job Status', { exact: true }).first();
  const card = title.locator('xpath=ancestor::*[.//text()[normalize-space()="Cancelled"] or .//text()[normalize-space()="No data found"]][1]');
  const dashText = (await card.innerText()).replace(/[ \t]+/g, ' ');
  const empty = /No data found/i.test(dashText) && !/Cancelled/.test(dashText);
  const dash = (label: string) => (empty ? 0 : Number(dashText.match(new RegExp(`${label}\\s*\\n?\\s*(\\d+)`))?.[1] ?? NaN));
  const d = { Submitted: dash('Submitted'), 'In Progress': dash('In Progress'), Pending: dash('Pending'), Done: dash('Done'), Cancelled: dash('Cancelled') };
  await this.pages.reports.openReport('Job Statistics');
  const r = this.pages.reports;
  const rep = { Submitted: await r.statCard('Jobs Submitted'), 'In Progress': await r.statCard('Jobs In Progress'), Pending: await r.statCard('Jobs Pending'), Done: await r.statCard('Jobs Completed'), Cancelled: await r.statCard('Jobs Canceled') };
  this.attach(JSON.stringify({ dashboard: d, report: rep, range: 'This week, By Time Closed (both defaults)' }, null, 2), 'application/json');
  expect(rep).toEqual(d);
});

Then('the Payments report should list the payment of {float} and include it in the total amount', async function (this: CommonWorld, amount: number) {
  const r = this.pages.reports;
  await r.openReport('Payments');
  const jobNumber = String(this.data.job!.number);
  const text = await r.text();
  this.attach(text.slice(0, 1500), 'text/plain');
  const rows = await this.page.locator('main table tbody tr').allInnerTexts();
  const row = rows.find((t) => t.includes(jobNumber) || t.includes(this.data.job!.client.lastName));
  expect(row, `payment for job #${jobNumber} in the Payments report`).toBeTruthy();
  expect(money(row!.split('\t').find((c) => /\$/.test(c)) ?? '')).toBe(amount);
  const total = money(text.match(/(\$[\d,.]+)\s*\n\s*Total amount/)?.[1] ?? '');
  const amounts = (await r.column('Amount')).map(money);
  this.attach(`Total amount card: ${total}; amounts listed: ${amounts.join(', ')}`, 'text/plain');
  expect(total).toBeCloseTo(amounts.reduce((a, b) => a + b, 0), 2);
});

Then('the Jobs report should list the job with its client, type, service area, status and technician', async function (this: CommonWorld) {
  const r = this.pages.reports;
  await r.openReport('Jobs');
  const job = this.data.job!;
  await r.setDateField('By: Job created');
  await r.sortBy('Job #', 'Desc');
  const row = this.page.locator('main table tbody tr').filter({ has: this.page.getByRole('link', { name: String(job.number), exact: true }) }).first();
  await expect(row, `job #${job.number} in the Jobs report`).toBeVisible({ timeout: TIMEOUT.network });
  const cells = Object.fromEntries((await r.headers()).map((h, i) => [h, '']));
  const values = await row.locator('td').allInnerTexts();
  Object.keys(cells).forEach((h, i) => (cells[h] = (values[i] ?? '').trim()));
  this.attach(JSON.stringify(cells, null, 2), 'application/json');
  expect(cells['Client']).toContain(job.client.lastName);
  expect(cells['Job Type']).toBe(job.jobType);
  expect(cells['Service Area']).toBe(this.data.serviceArea!.name);
  expect(cells['Status']).toMatch(/SUBMITTED/i);
  expect(cells['Tech']).toBe(this.data.technician!.name);
});

// ------------------------------------------------------------------ sort / filter / export

Then('sorting the {string} report by {string} should order it ascending, then descending', async function (this: CommonWorld, report: ReportName, header: string) {
  const r = this.pages.reports;
  await r.openReport(report);
  await r.setDateRange('Last 30 days').catch(() => undefined);
  const parse = (v: string) => (/^\$?-?[\d,.]+$/.test(v) ? money(v) : /\d{4}/.test(v) && !Number.isNaN(Date.parse(v)) ? Date.parse(v) : v.toLowerCase());
  const cmp = (a: string, b: string) => {
    const x = parse(a), y = parse(b);
    return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
  };
  for (const dir of ['Asc', 'Desc'] as const) {
    await r.sortBy(header, dir);
    const values = (await r.column(header)).filter((v) => v && !/No results/i.test(v));
    this.attach(`${dir} (${values.length} rows): ${values.join(' | ')}`, 'text/plain');
    const sorted = [...values].sort(cmp);
    if (dir === 'Desc') sorted.reverse();
    expect(values, `${report} report sorted by ${header} ${dir}`).toEqual(sorted);
  }
});

Then('filtering the Jobs report by status {string} should list only {string} jobs', async function (this: CommonWorld, status: string, shown: string) {
  const r = this.pages.reports;
  await r.openReport('Jobs');
  await r.setDateRange('Last 30 days').catch(() => undefined);
  await r.main.getByRole('combobox').filter({ hasText: /All Statuses/ }).or(r.main.getByRole('button', { name: /All Statuses/ })).first().click();
  await this.page.getByRole('option', { name: status, exact: true }).or(this.page.getByRole('menuitemcheckbox', { name: status })).or(this.page.getByRole('checkbox', { name: status })).or(this.page.getByText(status, { exact: true })).last().click();
  await this.page.keyboard.press('Escape');
  await r.settle();
  const col = await r.column('Status');
  this.attach(col.join(', '), 'text/plain');
  expect(col.length, 'rows after filtering').toBeGreaterThan(0);
  expect(col.filter((c) => c.toUpperCase() !== shown.toUpperCase())).toEqual([]);
});

Then('exporting the {string} report should download a file with its rows', async function (this: CommonWorld, report: ReportName) {
  const r = this.pages.reports;
  await r.openReport(report);
  await r.setDateRange('Last 30 days').catch(() => undefined);
  if (report !== 'Job Statistics' && (await r.rowCount()) === 0) {
    this.attach(`No ${report} rows in the last 30 days: the export action is disabled, nothing to export.`, 'text/plain');
    return 'skipped';
  }
  const res = await r.exportAll().catch((e) => ({ download: undefined, formats: [] as string[], dialogText: String(e) }));
  const download = res.download;
  this.attach(`Export dialog: ${res.dialogText}\nFormats: ${res.formats.join(', ') || '(none listed)'}`, 'text/plain');
  expect(download, `a file download after Export on the ${report} report`).toBeTruthy();
  const file = path.join(ENV.paths.reports, 'downloads', `${report.replace(/\s/g, '-')}-${download!.suggestedFilename()}`);
  await download!.saveAs(file);
  const content = fs.readFileSync(file);
  const head = /\.(csv|txt)$/i.test(file) ? content.toString('utf8').split(/\r?\n/).slice(0, 3).join('\n') : `${content.length} bytes`;
  this.attach(`${download!.suggestedFilename()}\n${head}`, 'text/plain');
  expect(content.length).toBeGreaterThan(20);
});

// ------------------------------------------------------------------ phone and tablet (SCRUM-301)

Then('the {string} report should be usable at {int}x{int}', async function (this: CommonWorld, report: ReportName, w: number, h: number) {
  await this.page.setViewportSize({ width: w, height: h });
  await this.pages.reports.openReport(report);
  const m = await this.page.evaluate(() => {
    const doc = document.documentElement;
    const wide = Array.from(document.querySelectorAll('main *'))
      .filter((e) => {
        const r = e.getBoundingClientRect();
        if (r.right <= window.innerWidth + 1 || r.width === 0) return false;
        // allowed when inside a horizontally scrollable container (tables)
        for (let p = e.parentElement; p; p = p.parentElement) {
          const s = getComputedStyle(p);
          if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && p.scrollWidth > p.clientWidth) return false;
        }
        return true;
      })
      .slice(0, 5)
      .map((e) => `${e.tagName}.${(e as HTMLElement).className?.toString().slice(0, 40)} "${(e as HTMLElement).innerText?.slice(0, 30)}" right=${Math.round(e.getBoundingClientRect().right)}`);
    return { pageScroll: doc.scrollWidth - window.innerWidth, wide };
  });
  await this.page.screenshot({ path: path.join(ENV.paths.reports, 'screenshots', `${report}-${w}x${h}.png`), fullPage: false });
  this.attach(JSON.stringify(m, null, 2), 'application/json');
  expect(m.pageScroll, `page scrolls sideways by ${m.pageScroll}px at ${w}px wide`).toBeLessThanOrEqual(1);
  expect(m.wide, 'elements cut off at the right edge (not in a scrollable table)').toEqual([]);
});

// ------------------------------------------------------------------ colour scheme (SCRUM-298)

Then('there should be a dashboard colour scheme setting', async function (this: CommonWorld) {
  const places = ['/dashboard', '/dashboard/settings', '/dashboard/accounts'];
  const found: string[] = [];
  for (const p of places) {
    await this.page.goto(`${ENV.baseUrl}/${this.franchiseeId}${p}`, { waitUntil: 'domcontentloaded' });
    await this.page.waitForTimeout(3000);
    const hits = await this.page.locator('main').getByText(/colou?r scheme|dashboard colou?r|theme|palette/i).allInnerTexts();
    if (hits.length) found.push(`${p}: ${hits.join(', ')}`);
  }
  this.attach(found.join('\n') || `No colour scheme control on ${places.join(', ')}`, 'text/plain');
  expect(found, 'SCRUM-298: a dashboard colour scheme setting').not.toEqual([]);
});
