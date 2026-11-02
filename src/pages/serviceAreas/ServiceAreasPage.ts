import { expect } from '@playwright/test';
import { SELECTOR, TIMEOUT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { serviceAreasLocators } from './serviceAreas.locators';

export class ServiceAreasPage extends BasePage {
  readonly name = 'ServiceAreas';
  readonly route = '/settings/service-areas';
  readonly el = serviceAreasLocators;
  protected readonly readyElement = this.el.addButton;

  row(name: string) {
    return this.page.locator(SELECTOR.tableRows).filter({ hasText: name }).first();
  }

  enabledSwitch(name: string) {
    return this.row(name).getByRole('switch');
  }

  async startAdd() {
    await this.click(this.el.addButton);
  }

  async search(name: string) {
    await this.fill(this.el.searchInput, name);
    await this.ctx.network.waitForIdle(this.page);
  }

  async expectListed(name: string, zips: string[] = []) {
    await this.search(name);
    const row = this.row(name);
    await expect(row).toBeVisible({ timeout: TIMEOUT.visible });
    for (const z of zips) await expect(row).toContainText(z);
    await expect(this.enabledSwitch(name)).toHaveAttribute('aria-checked', 'true');
  }

  /** Flips the "Enabled" switch of a listed area and waits until it shows the requested state. */
  async setEnabled(name: string, enabled: boolean) {
    const sw = this.enabledSwitch(name);
    if (((await sw.getAttribute('aria-checked')) === 'true') !== enabled) await sw.click();
    await this.ctx.network.waitForIdle(this.page);
    await expect(sw).toHaveAttribute('aria-checked', String(enabled), { timeout: TIMEOUT.network });
  }
}
