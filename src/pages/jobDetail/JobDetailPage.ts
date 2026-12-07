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
    // Service area and technician fill in after the rest of the page; wait briefly for them.
    await expect
      .poll(async () => [(await this.text(this.el.techSelect)).trim(), (await this.text(this.el.serviceAreaSelect)).trim()].every(Boolean), { timeout: 15_000 })
      .toBe(true)
      .catch(() => undefined);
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

  /** Opens the status menu and reports whether `label` can be selected by the current role. */
  async isStatusSelectable(label: string) {
    await (await this.$(this.el.statusSelect)).click();
    const option = this.page.getByRole('option', { name: new RegExp(`^${label}$`) }).first();
    await option.waitFor({ state: 'visible', timeout: TIMEOUT.visible });
    const disabled = (await option.getAttribute('aria-disabled')) === 'true';
    await this.page.keyboard.press('Escape');
    await expect(option).toBeHidden();
    return !disabled;
  }

  /** Picks another technician in "Assign Tech" on the Details tab. */
  async chooseTech(name: string | RegExp) {
    await this.chooseOption(this.el.techSelect, name);
    await this.ctx.network.waitForIdle(this.page);
  }

  /** Clicks a save button on the job page when the page shows one (some edits save immediately). */
  async saveIfNeeded() {
    const save = this.page.getByRole('button', { name: /^(Save|Save changes|Update Job|Update)$/ }).first();
    if (await save.isVisible().catch(() => false)) {
      await save.click();
      await this.ctx.network.waitForIdle(this.page);
    }
  }

  /** Opens one of the job tabs (Details, Items, Payments, Attachments). */
  async openTab(tab: 'Details' | 'Items' | 'Payments' | 'Attachments') {
    const def = { Details: this.el.detailsTab, Items: this.el.itemsTab, Payments: this.el.paymentsTab, Attachments: this.el.attachmentsTab }[tab];
    await this.click(def);
    await this.ctx.network.waitForIdle(this.page);
  }

  /** The caption under a tab, e.g. "$25.50 balance" for Payments. */
  async tabCaption(tab: 'Details' | 'Items' | 'Payments' | 'Attachments') {
    const def = { Details: this.el.detailsTab, Items: this.el.itemsTab, Payments: this.el.paymentsTab, Attachments: this.el.attachmentsTab }[tab];
    return (await this.text(def)).replace(new RegExp(`^${tab}\\s*`), '').trim();
  }

  /** Records a payment from the Payments tab (Add Payment → amount, type → Charge). */
  async addPayment(amount: number, typeLabel: string) {
    await this.click(this.el.addPaymentButton);
    const dialog = this.page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await this.fill(this.el.paymentAmountInput, amount.toFixed(2));
    if (!new RegExp(`^${typeLabel}$`, 'i').test((await this.text(this.el.paymentTypeSelect)).trim())) {
      await this.chooseOption(this.el.paymentTypeSelect, new RegExp(`^${typeLabel}$`, 'i'));
    }
    await this.click(this.el.chargeButton);
    await expect(dialog).toBeHidden({ timeout: TIMEOUT.save });
    await this.ctx.network.waitForIdle(this.page);
  }

  /** Total / Amount Paid / Remaining as shown on the Payments tab. */
  async paymentSummary() {
    const full = (await this.page.locator('body').innerText()).replace(/\s+/g, ' ');
    const text = full.slice(Math.max(0, full.indexOf('Payment Summary')));
    // Amounts may be negative ("-$25.50" / "$-25.50") once more is paid than invoiced.
    const amount = '(-?\\$?-?[\\d,]+(?:\\.\\d+)?)';
    const m = text.match(new RegExp(`Total ${amount} Amount Paid ${amount} Remaining ${amount}`));
    if (!m) throw new Error(`Payment summary not found on the Payments tab: ${text.slice(0, 300)}`);
    const n = (s: string) => Number(s.replace(/[$,]/g, '').replace(/^-?-/, '-'));
    return { total: n(m[1]), paid: n(m[2]), remaining: n(m[3]) };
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
