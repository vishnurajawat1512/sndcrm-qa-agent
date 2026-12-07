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
      // Day/Week cards carry an aria-label; the Month view shows the job number as text.
      const hit =
        typeof text === 'number'
          ? this.jobCard(text).or(this.page.locator(SELECTOR.pageContent).getByText(new RegExp(`#${text}\\b`))).first()
          : this.page.locator(SELECTOR.pageContent).getByText(text).first();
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

  async setView(view: 'Day' | 'Week' | 'Month') {
    await this.click({ Day: this.el.dayViewButton, Week: this.el.weekViewButton, Month: this.el.monthViewButton }[view]);
    await this.ctx.network.waitForIdle(this.page);
  }

  /** The visible date range on the "Jump to date" button, e.g. "Nov 8 – 14, 2026". */
  async visibleRange() {
    return (await this.text(this.el.jumpToDateButton)).trim();
  }

  /** Goes to Today, then steps forward `days` periods of the current view (Day view: days). */
  async stepFromToday(steps: number) {
    await this.click(this.el.todayButton);
    await this.ctx.network.waitForIdle(this.page);
    for (let i = 0; i < steps; i++) {
      await this.click(this.el.nextButton);
      await this.ctx.network.waitForIdle(this.page);
    }
  }

  /** Narrows the schedule to one technician with the multi-select filter. */
  async filterTechnician(name: string) {
    const combo = this.page.getByRole('combobox', { name: /Technicians/ });
    await combo.click();
    const options = this.page.getByRole('option');
    await options.first().waitFor({ timeout: TIMEOUT.visible });
    const offered = (await options.allInnerTexts()).map((o) => o.trim());
    const option = options.filter({ hasText: name }).first();
    if (!(await option.count())) {
      await this.page.keyboard.press('Escape');
      throw new Error(`Technician "${name}" is not offered in the schedule's Technician filter (${offered.length} technicians listed, alphabetically up to "${offered[offered.length - 1]}")`);
    }
    await option.click();
    await this.page.keyboard.press('Escape');
    await this.ctx.network.waitForIdle(this.page);
  }

  /** Visible job numbers in the current view. */
  async visibleJobNumbers() {
    const labels = await this.page.locator('button[aria-label^="#"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    return labels.map((l) => Number(l.match(/^#(\d+)/)?.[1])).filter(Boolean);
  }

  /** Drags a job card down by `hours` in the Day/Week time grid; the card's height spans its duration. */
  async dragJob(jobNumber: number, hours: number, durationHours: number) {
    const card = this.jobCard(jobNumber);
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    const dy = (box.height / durationHours) * hours;
    const x = box.x + box.width / 2;
    const y = box.y + Math.min(10, box.height / 2);
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    for (let i = 1; i <= 12; i++) await this.page.mouse.move(x, y + (dy * i) / 12, { steps: 3 });
    await this.page.mouse.up();
    await this.ctx.network.waitForIdle(this.page);
  }
}
