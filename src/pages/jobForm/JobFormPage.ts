import { expect } from '@playwright/test';
import type { JobData } from '../../support/payloadBuilder';
import { uiDate, uiTime, windowMinutes } from '../../support/utils';
import { SELECTOR, TIMEOUT, URL_PATTERN } from '../../support/constants';
import { BasePage } from '../BasePage';
import { jobFormLocators } from './jobForm.locators';

export class JobFormPage extends BasePage {
  readonly name = 'JobForm';
  readonly route = '/jobs/new-jobs';
  readonly el = jobFormLocators;
  protected readonly readyElement = this.el.jobTypeSelect;

  async selectExistingClient(search: string, option: string | RegExp) {
    await this.chooseOption(this.el.clientSearchInput, option, search);
  }

  async fillNewClient(job: JobData) {
    const c = job.client;
    await this.fill(this.el.firstNameInput, c.firstName);
    await this.fill(this.el.lastNameInput, c.lastName);
    await this.fill(this.el.companyInput, c.companyName);
    await this.fill(this.el.emailInput, c.email);
    await this.fill(this.el.phoneInput, c.phone);
    await this.pickSuggestion(this.el.addressInput, c.address.search, new RegExp(`^${c.address.addressLine}\\s*${c.address.city}, CA`));
  }

  async chooseJobType(name: string) {
    await this.chooseOption(this.el.jobTypeSelect, name);
  }

  async chooseJobSource(name: string) {
    await this.chooseOption(this.el.jobSourceSelect, name);
  }

  async chooseServiceLocation(name: string | RegExp) {
    await this.chooseOption(this.el.serviceLocationSelect, name);
  }

  async schedule() {
    return {
      startDate: await this.value(this.el.startDateInput),
      startTime: await this.text(this.el.startTimeSelect),
      endDate: await this.value(this.el.endDateInput),
      endTime: await this.text(this.el.endTimeSelect),
    };
  }

  async scheduleWindowMinutes() {
    const s = await this.schedule();
    return windowMinutes(s.startDate, s.startTime, s.endDate, s.endTime);
  }

  /** Sets start date/time; the app derives the end from the job type duration. */
  async setStart(start: Date) {
    const date = await this.$(this.el.startDateInput);
    await date.click();
    await date.fill(uiDate(start));
    await date.press('Enter');
    await date.press('Tab');
    if ((await date.inputValue()) !== uiDate(start)) {
      // fall back to the calendar icon next to the input
      await this.pickDate(date.locator('xpath=following-sibling::*[1] | ../button | ../*[name()="svg"]').first(), start);
    }
    await expect(date).toHaveValue(uiDate(start));
    const selects = this.page.locator(`${SELECTOR.pageContent} select`).filter({ has: this.page.locator('option', { hasText: SELECTOR.timeOption }) });
    await selects.first().selectOption({ label: uiTime(start) }, { force: true });
    await this.ctx.network.waitForIdle(this.page, TIMEOUT.probe);
  }

  async chooseTeamMember(name: string | RegExp) {
    await this.chooseOption(this.el.teamMemberSelect, name);
  }

  /** Options in "Assign Team Member", e.g. "Jane Doe (3 left)". */
  async teamMemberOptions(): Promise<string[]> {
    await this.click(this.el.teamMemberSelect);
    const opts = this.page.getByRole('option');
    await opts.first().waitFor({ timeout: TIMEOUT.network }).catch(() => undefined);
    const texts = await opts.allInnerTexts();
    await this.page.keyboard.press('Escape');
    return texts.map((t) => t.trim());
  }

  /** "Daily limit full" warning shown when the chosen technician has no capacity left that day. */
  get dailyLimitDialog() {
    return this.page.getByRole('alertdialog', { name: 'Daily limit full' });
  }

  /** The technician currently shown in "Assign Team Member" (empty when none). */
  async selectedTeamMember() {
    return (await this.text(this.el.teamMemberSelect)).trim();
  }

  /** Clicks "Create Job" without waiting for a job page – used for validation checks. */
  async clickCreate() {
    await this.click(this.el.createJobButton);
    await this.ctx.network.waitForIdle(this.page, TIMEOUT.probe);
  }

  async expectNotCreated() {
    await expect(this.page).toHaveURL(new RegExp(`${this.route}$`));
    await expect(this.page).not.toHaveURL(URL_PATTERN.jobDetail);
  }

  async submit(): Promise<number> {
    await this.click(this.el.createJobButton);
    await this.page.waitForURL(URL_PATTERN.jobDetail, { timeout: TIMEOUT.redirect });
    return Number(this.page.url().match(URL_PATTERN.jobDetail)![1]);
  }
}
