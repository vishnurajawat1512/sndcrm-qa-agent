import { expect } from '@playwright/test';
import { TIMEOUT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { reportsLocators } from './reports.locators';

export type ReportName = 'Jobs' | 'Sales' | 'Job Statistics' | 'Payments' | 'Commissions';
const SLUG: Record<ReportName, string> = {
  Jobs: 'jobs-report',
  Sales: 'sales-report',
  'Job Statistics': 'job-statistics-report',
  Payments: 'payments-report',
  Commissions: 'commissions-report',
};

/** "Reports" in the sidebar and the report pages under /reports/<slug> (SCRUM-439). */
export class ReportsPage extends BasePage {
  readonly name = 'Reports';
  readonly route = '/reports';
  readonly el = reportsLocators;
  protected readonly readyElement = undefined;

  get main() {
    return this.page.locator('main main, main').first();
  }

  async openReport(report: ReportName) {
    await this.page.goto(this.url(`/reports/${SLUG[report]}`), { waitUntil: 'domcontentloaded' });
    // The page title is hidden on small screens; wait for the report body instead.
    // Phones show cards instead of a table; the Export button is on every report.
    await expect(this.main.getByRole('button', { name: /^Export( CSV)?$/ }).first()).toBeVisible({ timeout: TIMEOUT.network });
    await this.settle();
  }

  async settle() {
    await this.ctx.network.waitForIdle(this.page);
    await expect(this.main.getByText(/^Loading/)).toHaveCount(0, { timeout: TIMEOUT.network }).catch(() => undefined);
    await this.page.waitForTimeout(800);
  }

  async text() {
    return (await this.main.innerText()).replace(/[ \t]+/g, ' ');
  }

  /** Picks a date range ("Today", "Last 30 days", …) from the range picker. */
  async setDateRange(range: string) {
    const trigger = this.main.getByRole('combobox').filter({ hasText: /This week|Today|Yesterday|Last|This month|This year|Custom/ }).or(this.main.getByRole('button').filter({ hasText: /This week|Today|Yesterday|Last|This month|This year|Custom/ })).first();
    await trigger.click();
    await this.page.getByRole('option', { name: range, exact: true }).or(this.page.getByRole('menuitem', { name: range, exact: true })).or(this.page.getByRole('button', { name: range, exact: true })).first().click();
    await this.settle();
  }

  /** The "By …" selector next to the range (By Time Closed / By: Job end date …). */
  async setDateField(label: string) {
    const trigger = this.main.getByRole('combobox').filter({ hasText: /^By/ }).or(this.main.getByRole('button').filter({ hasText: /^By/ })).first();
    await trigger.click();
    await this.page.getByRole('option', { name: label, exact: true }).or(this.page.getByRole('menuitem', { name: label, exact: true })).first().click();
    await this.settle();
  }

  async headers() {
    return (await this.main.locator('table thead th').allInnerTexts()).map((h) => h.trim());
  }

  async column(header: string) {
    const headers = await this.headers();
    const i = headers.indexOf(header);
    if (i < 0) throw new Error(`No "${header}" column: ${headers.join(', ')}`);
    return (await this.main.locator(`table tbody tr td:nth-child(${i + 1})`).allInnerTexts()).map((t) => t.trim());
  }

  /** Rows in the report's grid (the first table); the summary tables below it are not counted. */
  async rowCount() {
    const rows = await this.main.locator('table').first().locator('tbody tr').allInnerTexts();
    return rows.filter((r) => !/No results/i.test(r)).length;
  }

  /** "Showing 1 to 10 of 42 results" → 42. */
  async total() {
    const m = (await this.text()).match(/Showing \d+ to \d+ of (\d+)/);
    return m ? Number(m[1]) : undefined;
  }

  /** Column headers open an Asc / Desc menu on pointer-down. */
  async sortBy(header: string, direction: 'Asc' | 'Desc') {
    await this.page.keyboard.press('Escape');
    const button = this.main.locator('table thead').getByRole('button', { name: header, exact: true });
    await button.scrollIntoViewIfNeeded();
    await button.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse' });
    const item = this.page.getByRole('menuitem', { name: direction, exact: true });
    await expect(item, `"${direction}" in the ${header} column menu`).toBeVisible({ timeout: TIMEOUT.visible });
    await item.click({ timeout: 5000 }).catch(() => item.click({ force: true }));
    await this.settle();
  }

  /** Export dialog: all matching records, CSV when offered, then the download button. */
  async exportAll() {
    await this.main.getByRole('button', { name: /^Export( CSV)?$/ }).first().click();
    const dialog = this.page.locator('[role=dialog]').filter({ hasText: /Export/ }).last();
    await expect(dialog).toBeVisible({ timeout: TIMEOUT.visible });
    const all = dialog.getByText(/All matching records/);
    if (await all.isVisible().catch(() => false)) await all.click();
    const format = dialog.getByRole('combobox').or(dialog.getByRole('button', { name: /PDF report|CSV|Excel/ })).first();
    const formats: string[] = [];
    if (await format.isVisible().catch(() => false)) {
      await format.click();
      const opts = this.page.getByRole('option');
      if (await opts.first().isVisible({ timeout: 1500 }).catch(() => false)) {
        formats.push(...(await opts.allInnerTexts()).map((o) => o.trim()));
        const csv = formats.find((f) => /csv/i.test(f));
        await this.page.getByRole('option', { name: csv ?? formats[0], exact: true }).click();
      }
    }
    const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ');
    const download = this.page.waitForEvent('download', { timeout: TIMEOUT.network });
    // The dialog has two download buttons; the lower one is disabled when there are no rows.
    const buttons = dialog.getByRole('button', { name: /^Download/ });
    const n = await buttons.count();
    let clicked = false;
    for (let i = n - 1; i >= 0 && !clicked; i--) if (await buttons.nth(i).isEnabled()) { await buttons.nth(i).click(); clicked = true; }
    if (!clicked) throw new Error(`Every Download button in the export dialog is disabled: ${dialogText}`);
    return { download: await download, formats, dialogText };
  }

  /** Stat card on Job Statistics: the number shown above its label (e.g. "Jobs Completed"). */
  async statCard(label: string) {
    const m = (await this.text()).match(new RegExp(`([\\d,.$]+)\\s*\\n\\s*${label}\\b`));
    if (!m) throw new Error(`Stat "${label}" not found on the report`);
    return Number(m[1].replace(/[$,]/g, ''));
  }
}
