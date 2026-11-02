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
