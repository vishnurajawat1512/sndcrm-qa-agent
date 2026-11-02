import { expect } from '@playwright/test';
import type { ClientData } from '../../support/payloadBuilder';
import { MESSAGES, TIMEOUT, URL_PATTERN } from '../../support/constants';
import { BasePage } from '../BasePage';
import { clientFormLocators } from './clientForm.locators';

export class ClientFormPage extends BasePage {
  readonly name = 'ClientForm';
  readonly route = '/clients/new-clients';
  readonly el = clientFormLocators;
  protected readonly readyElement = this.el.firstNameInput;

  async fillContact(c: ClientData) {
    await this.fill(this.el.firstNameInput, c.firstName);
    await this.fill(this.el.lastNameInput, c.lastName);
    await this.fill(this.el.companyInput, c.companyName);
    await this.fill(this.el.phoneInput, c.phone);
    await this.fill(this.el.emailInput, c.email);
  }

  async fillAddress(c: ClientData) {
    const a = c.address;
    await this.pickSuggestion(this.el.addressInput, a.search, new RegExp(`^${a.addressLine}\\s*${a.city}, CA`));
  }

  async autofilledAddress() {
    return {
      city: await this.value(this.el.cityInput),
      region: await this.value(this.el.regionInput),
      postalCode: await this.value(this.el.postalCodeInput),
      country: await this.value(this.el.countryInput),
    };
  }

  async chooseServiceLocation(name: string | RegExp) {
    await this.chooseOption(this.el.serviceLocationSelect, name);
  }

  /** Ad Source is mandatory; picks the given source or the first one offered. */
  async chooseAdSource(name?: string) {
    await this.click(this.el.adSourceSelect);
    const opt = name ? this.page.getByRole('option', { name, exact: true }) : this.page.getByRole('option').first();
    await opt.click();
  }

  async save() {
    await this.click(this.el.saveButton);
    await this.ctx.network.waitForIdle(this.page);
  }

  async create(c: ClientData, serviceLocation: string | RegExp) {
    await this.fillContact(c);
    await this.chooseAdSource(c.adSource);
    await this.fillAddress(c);
    await this.chooseServiceLocation(serviceLocation);
    await this.save();
  }

  async expectSavedSuccessfully() {
    await expect(this.page).not.toHaveURL(URL_PATTERN.clientForm, { timeout: TIMEOUT.save });
  }

  async expectNotSaved() {
    await expect(this.page).toHaveURL(URL_PATTERN.clientForm);
  }

  async expectPhoneRequiredFeedback() {
    await this.expectNotSaved();
    const phone = await this.$(this.el.phoneInput);
    const invalid = await phone.evaluate((el) => !(el as HTMLInputElement).checkValidity() || el.getAttribute('aria-invalid') === 'true');
    const message = await this.page.getByText(MESSAGES.phoneRequired).first().isVisible().catch(() => false);
    expect(invalid || message, 'no validation feedback for the missing mobile number').toBe(true);
  }

  async expectDuplicatePhoneRejected() {
    await expect(this.page.getByText(MESSAGES.duplicatePhone).first()).toBeVisible({ timeout: TIMEOUT.visible });
    await this.expectNotSaved();
  }
}
