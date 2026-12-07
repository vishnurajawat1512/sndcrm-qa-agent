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

  /** Column headers open an Asc/Desc menu on pointer-down (same table component as Jobs). */
  async sortBy(header: string, direction: 'Asc' | 'Desc') {
    await this.page.keyboard.press('Escape');
    const button = this.page.locator('main table thead').getByRole('button', { name: header, exact: true });
    await button.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse' });
    const item = this.page.getByRole('menuitem', { name: direction, exact: true });
    await expect(item, `"${direction}" in the ${header} column menu`).toBeVisible({ timeout: TIMEOUT.visible });
    await item.click();
    await this.ctx.network.waitForIdle(this.page);
  }

  async column(header: string) {
    const headers = (await this.page.locator('main table thead th').allInnerTexts()).map((h) => h.trim());
    const index = headers.indexOf(header);
    if (index < 0) throw new Error(`No "${header}" column: ${headers.join(', ')}`);
    return this.columnValues(index);
  }

  async openEdit(name: string) {
    await this.search(name);
    await this.row(name).getByRole('button', { name: 'Edit' }).or(this.row(name).getByRole('link', { name: 'Edit' })).first().click();
    await this.page.waitForURL(/\/service-areas\/[0-9a-f-]{36}/, { timeout: TIMEOUT.network });
    await expect(this.page.getByRole('button', { name: 'Update Service Area' })).toBeVisible({ timeout: TIMEOUT.network });
  }

  /** Row actions offered for an area (buttons, links and menu items behind a "more" button). */
  async rowActions(name: string) {
    await this.search(name);
    const row = this.row(name);
    const own = (await row.locator('button, a').evaluateAll((es) => es.map((e) => (e as HTMLElement).innerText.trim() || e.getAttribute('aria-label') || ''))).filter(Boolean);
    return own;
  }

  async filterStatus(option: 'All' | 'Enabled' | 'Disabled') {
    const combo = this.page.locator('main').getByText('Status:').locator('xpath=..').getByRole('combobox');
    await combo.click();
    const opts = this.page.getByRole('option');
    await expect(opts.first()).toBeVisible({ timeout: TIMEOUT.visible });
    const names = (await opts.allInnerTexts()).map((o) => o.trim());
    const wanted = option === 'Disabled' ? /^(disabled|inactive)$/i : option === 'Enabled' ? /^(enabled|active)$/i : /^all$/i;
    const pick = names.find((n) => wanted.test(n));
    if (!pick) throw new Error(`Status filter has no "${option}" option: ${names.join(', ')}`);
    await this.page.getByRole('option', { name: pick, exact: true }).click();
    await this.ctx.network.waitForIdle(this.page);
  }
}
