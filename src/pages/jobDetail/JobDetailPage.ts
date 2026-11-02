import { expect } from '@playwright/test';
import { MESSAGES, TIMEOUT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { jobDetailLocators } from './jobDetail.locators';

export class JobDetailPage extends BasePage {
  readonly name = 'JobDetail';
  readonly route = undefined;
  readonly el = jobDetailLocators;
  protected readonly readyElement = this.el.heading;

  async openByNumber(jobNumber: number) {
    await this.page.goto(this.url(`/jobs/${jobNumber}`), { waitUntil: 'domcontentloaded' });
    await this.waitForReady();
  }

  async jobNumber() {
    return Number((await this.text(this.el.heading)).match(/#(\d+)/)![1]);
  }

  async status() {
    return this.text(this.el.statusSelect);
  }

  async review() {
    return {
      heading: await this.text(this.el.heading),
      status: await this.status(),
      firstName: await this.value(this.el.firstNameInput),
      phone: await this.value(this.el.phoneInput),
      jobType: await this.value(this.el.jobTypeInput),
      jobSource: await this.value(this.el.jobSourceInput),
      description: await this.value(this.el.descriptionInput),
      startDate: await this.value(this.el.startDateInput),
      endDate: await this.value(this.el.endDateInput),
      serviceArea: await this.text(this.el.serviceAreaSelect),
      tech: await this.text(this.el.techSelect),
    };
  }

  /** Picks a status in the header dropdown and confirms any follow-up dialog. */
  async changeStatus(label: string) {
    await this.chooseOption(this.el.statusSelect, new RegExp(`^${label}$`));
    const dialog = this.page.getByRole('alertdialog').or(this.page.getByRole('dialog')).first();
    if (await dialog.isVisible().catch(() => false)) {
      await dialog.getByRole('button', { name: MESSAGES.statusConfirm }).first().click();
    }
    await this.ctx.network.waitForIdle(this.page);
    await expect(await this.$(this.el.statusSelect)).toHaveText(label, { timeout: TIMEOUT.visible });
  }
}
