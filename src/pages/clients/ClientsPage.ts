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

  /** Searches by name and expects the client row with its phone number. */
  async expectListedByName(c: ClientData) {
    await this.search(c.lastName);
    const row = this.row(c.lastName);
    await expect(row).toBeVisible({ timeout: TIMEOUT.visible });
    await expect(row).toContainText(c.firstName);
    await expect(row).toContainText(c.phone);
  }
}
