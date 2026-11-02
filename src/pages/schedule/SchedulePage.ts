import { expect } from '@playwright/test';
import { RULES, SELECTOR, TIMEOUT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { scheduleLocators } from './schedule.locators';

export class SchedulePage extends BasePage {
  readonly name = 'Schedule';
  readonly route = '/schedule';
  readonly el = scheduleLocators;
  protected readonly readyElement = this.el.heading;

  /** Job cards are buttons labelled "#3145 · Locksmith · 1:30 PM – 2:30 PM". */
  jobCard(jobNumber: number) {
    return this.page.locator(`button[aria-label^="#${jobNumber} "]`).first();
  }

  async jobCardLabel(jobNumber: number) {
    return this.jobCard(jobNumber).getAttribute('aria-label');
  }

  /** Looks for a job (number or text) in the current view, paging forward up to `pages` times. */
  async findJob(text: string | RegExp | number, pages: number = RULES.schedulePagesToSearch) {
    for (let i = 0; i <= pages; i++) {
      const hit = typeof text === 'number' ? this.jobCard(text) : this.page.locator(SELECTOR.pageContent).getByText(text).first();
      if (await hit.isVisible().catch(() => false)) return hit;
      if (i < pages && (await this.isVisible(this.el.nextButton, TIMEOUT.tiny))) {
        await this.click(this.el.nextButton);
        await this.ctx.network.waitForIdle(this.page);
      }
    }
    return undefined;
  }

  async expectJobScheduled(text: string | RegExp | number) {
    const hit = await this.findJob(text);
    expect(hit, `Job "${text}" not found on the schedule`).toBeTruthy();
  }
}
