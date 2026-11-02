import { Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { CommissionCalculator } from '../support/commission';
import { TEXT, type CommonWorld } from '../support/commonWorld';
import type { TimesheetTab } from '../pages/timesheets/TimesheetsPage';

// ---------- timesheets ----------
Then('the timesheet table should show the columns {string}', async function (this: CommonWorld, cols: string) {
  const headers = await this.pages.timesheets.tableHeaders();
  for (const c of cols.split(',').map((s) => s.trim())) expect(headers, `columns: ${headers.join(', ')}`).toContainEqual(expect.stringMatching(new RegExp(c, 'i')));
});

Then('every completed timesheet entry cost should equal duration times rate', async function (this: CommonWorld) {
  const rows = await this.pages.timesheets.rows();
  this.attach(JSON.stringify(rows.slice(0, 10), null, 2), 'application/json');
  expect(rows.length, 'no timesheet entries to verify').toBeGreaterThan(0);
  const bad = await this.pages.timesheets.costMismatches();
  const suspicious = await this.pages.timesheets.suspiciousEntries();
  if (suspicious.length) this.attach(`WARNING – ${suspicious.length} entries longer than 24h (missed clock-out?):\n${JSON.stringify(suspicious, null, 2)}`, 'text/plain');
  expect(bad, JSON.stringify(bad, null, 2)).toEqual([]);
});

When('I open the timesheet {string} tab', async function (this: CommonWorld, tab: TimesheetTab) {
  await this.pages.timesheets.openTab(tab);
});

Then("the commission figures should match the technician's commission settings", async function (this: CommonWorld) {
  const api = await this.api();
  const report = await api.commissionsReport({});
  const calc = new CommissionCalculator();
  const mismatches = await calc.verifyReport(report, (userId) => api.commissionSettings(userId));
  this.attach(JSON.stringify(mismatches, null, 2), 'application/json');
  expect(mismatches).toEqual([]);
});

// ---------- schedule ----------
Then('the job should appear on the schedule with its time window', async function (this: CommonWorld) {
  const job = this.data.job!;
  const schedule = this.pages.schedule;
  await schedule.expectJobScheduled(job.number!);
  const label = await schedule.jobCardLabel(job.number!);
  this.attach(`Schedule card: ${label}`, 'text/plain');
  expect(label).toContain(`#${job.number}`);
  expect(label).toContain(`${this.utils.uiTime(job.start)}${TEXT.timeRangeSeparator}${this.utils.uiTime(job.end)}`);
});

// ---------- masking ----------
Then('the franchisee should have an active masked number', async function (this: CommonWorld) {
  const api = await this.api();
  const m = await api.maskedNumber();
  expect(m.status).toBe('active');
  expect(m.primaryMaskedNumber?.status).toBe('active');
  expect(m.primaryMaskedNumber?.phoneNumber).toMatch(/^\d{10}$/);
  this.data.maskedNumbers = [m.primaryMaskedNumber?.phoneNumber, m.secondaryMaskedNumber?.phoneNumber].filter(Boolean);
});

When('I collect the phone numbers shown on the {string} page', async function (this: CommonWorld, page: string) {
  const po = page === 'Calls' ? this.pages.calls : this.pages.messaging;
  await po.open();
  this.data.shownNumbers = await po.visiblePhoneNumbers();
});

Then('no technician personal number should be exposed', async function (this: CommonWorld) {
  const api = await this.api();
  const techPhones = (await api.users({ canBeAssignedToJobs: true }))
    .map((u) => this.utils.digits(u.phone ?? '').slice(-10))
    .filter((p) => p.length === 10);
  const leaked = (this.data.shownNumbers as string[]).filter((n) => techPhones.includes(n));
  expect(leaked, 'technician personal numbers visible instead of the masked number').toEqual([]);
});
