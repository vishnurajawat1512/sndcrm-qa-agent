/**
 * Grids, sorting and filters (SCRUM-440, standard from SCRUM-237/238/239/240):
 * 3-state header toggle (ASC → DESC → none) with a direction arrow, server-side sort across all
 * data, sort kept across paging and filters, date range and user filters.
 */
import { Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { ENV } from '../../config/env';
import type { CommonWorld } from '../support/commonWorld';
import { TIMEOUT } from '../support/constants';
import { Grid, isSorted } from '../pages/shared/Grid';

const grids = new WeakMap<CommonWorld, Grid>();
const grid = (w: CommonWorld) => {
  if (!grids.has(w)) grids.set(w, new Grid(w.page));
  const g = grids.get(w)!;
  g.listen();
  return g;
};

When('I open the grid at {string}', async function (this: CommonWorld, route: string) {
  grid(this);
  const url = route.startsWith('/super-admin') ? `${ENV.baseUrl}${route}` : `${ENV.baseUrl}/${this.franchiseeId}/dashboard${route}`;
  await this.page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(this.page.locator('main table thead').last()).toBeVisible({ timeout: TIMEOUT.network });
  await grid(this).settle();
});

Then('the {string} header should cycle ascending, descending and none, sorted by the server with an arrow showing the direction', async function (this: CommonWorld, column: string) {
  const g = grid(this);
  const style = await g.style(column);
  const record: Record<string, unknown> = { style };
  const problems: string[] = [];
  const step = async (label: 'asc' | 'desc' | 'none') => {
    const before = g.sortRequests.length;
    if (style === 'menu') {
      if (label === 'none') {
        const items = await g.menuItems(column);
        record.menuItems = items;
        const clear = items.find((i) => /none|clear|reset|unsort|default/i.test(i));
        if (!clear) {
          problems.push(`no third ("none") state: the ${column} menu only offers ${items.join(' / ')}`);
          return;
        }
        await g.chooseFromMenu(column, clear);
      } else await g.chooseFromMenu(column, label === 'asc' ? 'Asc' : 'Desc');
    } else await g.click(column);
    const state = await g.headerState(column);
    const values = await g.column(column);
    const reqs = g.sortRequests.slice(before);
    record[label] = { indicator: state, firstValues: values.slice(0, 6), sortRequest: reqs.map((r) => `${r.op} ${r.sort}`).slice(0, 2) };
    if (label !== 'none') {
      if (!isSorted(values, label)) problems.push(`${label}: rows not in ${label} order (${values.slice(0, 6).join(' | ')})`);
      if (state.state !== label) problems.push(`${label}: header shows "${state.state}" (icons ${state.icons || 'none'}, aria-sort ${state.ariaSort ?? 'none'})`);
      if (!reqs.some((r) => new RegExp(label, 'i').test(r.sort))) problems.push(`${label}: no ${label.toUpperCase()} sort sent to the server (client-side sort?)`);
    } else if (state.state !== 'none') problems.push(`none: header still shows "${state.state}"`);
  };
  await step('asc');
  await step('desc');
  await step('none');
  this.attach(JSON.stringify(record, null, 2), 'application/json');
  expect(problems, `${column} sorting (SCRUM-238 AC: "sort server-side with 3-state toggle")`).toEqual([]);
});

// ------------------------------------------------------------------ Jobs: all data / paging / filters

When('I sort the grid by {string} {string}', async function (this: CommonWorld, column: string, dir: 'Asc' | 'Desc') {
  const g = grid(this);
  if ((await g.style(column)) === 'menu') await g.chooseFromMenu(column, dir);
  else {
    await g.click(column);
    if ((await g.headerState(column)).state !== dir.toLowerCase()) await g.click(column);
  }
  (this.data as any).gridSort = { column, dir, page1: await g.column(column) };
});

Then('the first {string} value should be the {string} of all rows, not just this page', async function (this: CommonWorld, column: string, which: 'lowest' | 'highest') {
  const g = grid(this);
  const s = (this.data as any).gridSort;
  const first = s.page1[0];
  const opposite = s.dir === 'Asc' ? 'Desc' : 'Asc';
  await this.page.reload({ waitUntil: 'domcontentloaded' });
  await expect(this.page.locator('main table thead').last()).toBeVisible({ timeout: TIMEOUT.network });
  await g.settle();
  if ((await g.style(column)) === 'menu') await g.chooseFromMenu(column, opposite);
  await g.lastPage();
  const lastPage = await g.column(column);
  this.attach(`${s.dir} page 1 first: ${first}\n${opposite} last page: ${lastPage.join(' | ')}`, 'text/plain');
  expect(lastPage.at(-1), `the ${which} ${column} overall`).toBe(first);
});

When('I go to the next page of the grid', async function (this: CommonWorld) {
  await grid(this).nextPage();
});

When('I filter the jobs grid by the status tab {string}', async function (this: CommonWorld, status: string) {
  await this.pages.jobs.filterByStatus(status);
  await grid(this).settle();
});

Then('the grid should still be sorted by {string} {string}', async function (this: CommonWorld, column: string, dir: 'Asc' | 'Desc') {
  const g = grid(this);
  const values = await g.column(column);
  const state = await g.headerState(column);
  const s = (this.data as any).gridSort;
  this.attach(`page 1: ${s.page1.join(' | ')}\nnow: ${values.join(' | ')}\nheader: ${JSON.stringify(state)}`, 'text/plain');
  expect(values.length).toBeGreaterThan(0);
  expect(isSorted(values, dir.toLowerCase() as 'asc' | 'desc'), `${column} still ${dir}`).toBe(true);
  expect(state.state, 'direction arrow kept').toBe(dir.toLowerCase());
});

Then('the next page should continue the order of the first page', async function (this: CommonWorld) {
  const g = grid(this);
  const s = (this.data as any).gridSort;
  const page2 = await g.column(s.column);
  const all = [...s.page1, ...page2];
  this.attach(`page 1: ${s.page1.join(' | ')}\npage 2: ${page2.join(' | ')}`, 'text/plain');
  expect(isSorted(all, s.dir.toLowerCase()), 'pages 1 and 2 form one sorted sequence').toBe(true);
});

// ------------------------------------------------------------------ filters (SCRUM-240)

Then('every job listed should have been created today', async function (this: CommonWorld) {
  const g = grid(this);
  const created = await g.column('Created At');
  const today = new Date().toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' });
  this.attach(`today (account tz): ${today}\n${created.join('\n')}`, 'text/plain');
  expect(created.length).toBeGreaterThan(0);
  const parsed = created.map((c) => new Date(c)).filter((d) => !Number.isNaN(d.getTime()));
  const keys = parsed.map((d) => d.toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }));
  expect(keys.filter((k) => k !== today), 'rows created on another day').toEqual([]);
});

Then('the Activity Log should have a user filter that limits rows to that user', async function (this: CommonWorld) {
  const main = this.page.locator('main').last();
  await main.getByRole('button', { name: 'Show Filters' }).click();
  const users = main.getByText('All users', { exact: true }).first();
  await expect(users, 'SCRUM-440/240: "User filter on Activity Log"').toBeVisible({ timeout: TIMEOUT.visible });
  const totalBefore = (await main.innerText()).match(/TOTAL EVENTS\s*\n?\s*([\d,]+)/)?.[1];
  await users.click();
  await this.page.keyboard.type('Admin1');
  await this.page.waitForTimeout(1000);
  const option = this.page.getByRole('option').filter({ hasText: /Admin1 SND CRM/ }).first();
  await expect(option, 'Admin1 SND CRM offered in the Users filter').toBeVisible({ timeout: TIMEOUT.visible });
  const name = (await option.innerText()).trim().split('\n')[0];
  await option.click();
  await this.page.keyboard.press('Escape');
  await grid(this).settle();
  const rows = (await main.locator('table tbody tr').allInnerTexts()).filter((r) => !/No results/i.test(r));
  const total = (await main.innerText()).match(/TOTAL EVENTS\s*\n?\s*([\d,]+)/)?.[1];
  this.attach(`Total before: ${totalBefore}\nFiltered by ${name}: ${rows.length} rows on page, total events ${total}\n${rows.slice(0, 5).join('\n---\n')}`, 'text/plain');
  expect(rows.length, `rows for ${name}`).toBeGreaterThan(0);
  expect(total, 'TOTAL EVENTS changes after filtering by one user').not.toBe(totalBefore);
  expect(rows.filter((r) => !r.includes(name.split(' ')[0])), `rows not by ${name}`).toEqual([]);
});
