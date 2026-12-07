import { expect } from '@playwright/test';
import { JOB_STATUSES } from '../../api/sndApi';
import { JOBS_TABLE, SELECTOR, TIMEOUT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { jobsLocators } from './jobs.locators';

export class JobsPage extends BasePage {
  readonly name = 'Jobs';
  readonly route = '/jobs';
  readonly el = jobsLocators;
  protected readonly readyElement = this.el.searchInput;

  /** Status filter pills above the table, e.g. "Pending 238". */
  statusTab(label: string) {
    return this.page.locator(`${SELECTOR.pageContent} button`).filter({ hasText: new RegExp(`^${label}\\s*\\d*$`) }).first();
  }

  async statusCounts(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const s of JOB_STATUSES) {
      const tab = this.statusTab(s.label);
      if (await tab.count()) out[s.label] = Number((await tab.innerText()).replace(/\D/g, '') || 0);
    }
    return out;
  }

  async filterByStatus(label: string) {
    await this.statusTab(label).click();
    await this.ctx.network.waitForIdle(this.page);
  }

  /** Status column as rendered ("IN PROGRESS"). */
  async listedStatuses() {
    return this.columnValues(JOBS_TABLE.statusColumn);
  }

  private get content() {
    return this.page.locator(SELECTOR.pageContent).first();
  }

  /** Column headers are menu buttons (Asc / Desc); the menu opens on pointer-down. */
  async sortBy(header: string, direction: 'Asc' | 'Desc') {
    await this.page.keyboard.press('Escape');
    const button = this.content.locator('table thead').getByRole('button', { name: header, exact: true });
    await button.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse' });
    const item = this.page.getByRole('menuitem', { name: direction, exact: true });
    await expect(item, `"${direction}" in the ${header} column menu`).toBeVisible({ timeout: TIMEOUT.visible });
    await item.click();
    await this.ctx.network.waitForIdle(this.page);
  }

  /** Cell texts of a column, found by its header. */
  async column(header: string) {
    const headers = (await this.content.locator('table thead th').allInnerTexts()).map((h) => h.trim());
    const index = headers.indexOf(header);
    if (index < 0) throw new Error(`No "${header}" column: ${headers.join(', ')}`);
    return this.columnValues(index);
  }

  /** Date range ("Today", "Last 7 days", …) and which date it applies to ("By Time Created", …). */
  async setDateRange(range: string, field?: 'By Time Scheduled' | 'By Time Created' | 'By Time Closed') {
    const combos = this.content.getByRole('combobox');
    if (field) {
      await combos.filter({ hasText: /^By Time / }).first().click();
      await this.page.getByRole('option', { name: field, exact: true }).click();
      await this.ctx.network.waitForIdle(this.page);
    }
    await this.click(this.el.dateRangeSelect);
    await this.page.getByRole('option', { name: range, exact: true }).click();
    await this.ctx.network.waitForIdle(this.page);
  }

  /** "Filter results..." → a suggestion (tech, tag, job type, job source or service area). */
  async filterBy(value: string) {
    await this.fill(this.el.filterInput, value);
    const suggestion = this.page.getByRole('dialog').getByRole('button', { name: value, exact: true }).first();
    await expect(suggestion, `"${value}" offered in Filter results`).toBeVisible({ timeout: TIMEOUT.visible });
    await suggestion.click();
    await this.page.keyboard.press('Escape');
    await this.ctx.network.waitForIdle(this.page);
  }

  async search(term: string) {
    await this.fill(this.el.searchInput, term);
    await this.ctx.network.waitForIdle(this.page);
  }

  jobRow(jobNumber: number) {
    return this.page.locator(SELECTOR.tableRows).filter({ has: this.page.getByRole('link', { name: String(jobNumber), exact: true }) });
  }

  async expectJobListed(jobNumber: number) {
    await expect(this.jobRow(jobNumber)).toHaveCount(1, { timeout: TIMEOUT.visible });
  }

  async openJob(jobNumber: number) {
    await this.jobRow(jobNumber).getByRole('link', { name: String(jobNumber), exact: true }).click();
  }

  async pageIndicator() {
    return this.text(this.el.pageIndicator);
  }

  async nextPage() {
    await this.click(this.el.nextPageButton);
    await this.ctx.network.waitForIdle(this.page);
  }
}
