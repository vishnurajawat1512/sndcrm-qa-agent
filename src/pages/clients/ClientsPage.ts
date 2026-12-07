import { expect } from '@playwright/test';
import type { ClientData } from '../../support/payloadBuilder';
import { SELECTOR, TIMEOUT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { clientsLocators } from './clients.locators';

export class ClientsPage extends BasePage {
  readonly name = 'Clients';
  readonly route = '/clients';
  readonly el = clientsLocators;
  protected readonly readyElement = this.el.searchInput;

  async search(term: string) {
    await this.fill(this.el.searchInput, term);
    await this.ctx.network.waitForIdle(this.page);
  }

  row(text: string) {
    return this.page.locator(SELECTOR.tableRows).filter({ hasText: text }).first();
  }

  async startCreate() {
    await this.click(this.el.createClientButton);
  }

  async expectListed(c: ClientData) {
    await this.search(c.phone);
    const row = this.row(c.firstName);
    await expect(row).toBeVisible({ timeout: TIMEOUT.visible });
    await expect(row).toContainText(c.phone);
  }

  /** Searches for the client and opens its detail page from the name link. */
  async openClient(c: ClientData) {
    await this.search(c.lastName);
    await this.page.getByRole('link', { name: `${c.firstName} ${c.lastName}`, exact: true }).click();
    await this.page.waitForURL(/\/clients\/\d+/, { timeout: TIMEOUT.visible });
    await expect(this.page.getByRole('heading', { level: 1, name: `${c.firstName} ${c.lastName}` })).toBeVisible({ timeout: TIMEOUT.visible });
    await this.ctx.network.waitForIdle(this.page);
  }

  /** Count shown on a client detail tab button, e.g. "Payments" → the N in "Payments N". */
  async detailCount(tab: 'Jobs' | 'Estimates' | 'Invoices' | 'Payments' | 'Addresses' | 'Calls') {
    const label = await this.page.getByRole('button', { name: `${tab} ${tab} count` }).first().innerText();
    return Number(label.replace(/\D/g, ''));
  }

  /** Searches by name and expects the client row with its phone number. */
  async expectListedByName(c: ClientData) {
    await this.search(c.lastName);
    const row = this.row(c.lastName);
    await expect(row).toBeVisible({ timeout: TIMEOUT.visible });
    await expect(row).toContainText(c.firstName);
    await expect(row).toContainText(c.phone);
  }
}
