import { expect } from '@playwright/test';
import { MESSAGES, RULES, SELECTOR, TIMEOUT, URL_PATTERN } from '../../support/constants';
import { BasePage } from '../BasePage';
import { serviceAreaFormLocators } from './serviceAreaForm.locators';

export class ServiceAreaFormPage extends BasePage {
  readonly name = 'ServiceAreaForm';
  readonly route = '/settings/service-areas/new-service-area';
  readonly el = serviceAreaFormLocators;
  protected readonly readyElement = this.el.nameInput;

  colorButton(color: string) {
    return this.page.getByRole('button', { name: color, exact: true });
  }

  private get zipChips() {
    return this.page.locator(SELECTOR.zipChipRemove).locator('xpath=..');
  }

  async setName(name: string) {
    await this.fill(this.el.nameInput, name);
  }

  /** Marks the location on the map; the app derives and locks the timezone from it. */
  async searchZip(zip: string) {
    await this.pickSuggestion(this.el.zipSearchInput, zip, new RegExp(`^\\s*${zip}\\s*Zip Code`));
    await expect(await this.$(this.el.zipSearchInput)).toHaveValue(new RegExp(zip));
  }

  async timezoneText() {
    return this.text(this.el.timezoneSelect);
  }

  async chooseColor(color: string) {
    await this.colorButton(color).click();
  }

  /**
   * Draws a rectangle around the centre of the map (where the searched zip was placed).
   * A click on a Google POI opens an info window instead of adding a point, so if drawing mode
   * is still active afterwards the attempt is cancelled and retried with a different size.
   */
  async drawArea(sizes: readonly number[] = RULES.polygonSizes) {
    const map = await this.$(this.el.map);
    const drawingHint = this.page.getByRole('button', { name: MESSAGES.polygonDrawingHint });
    for (const size of sizes) {
      await this.click(this.el.drawPolygonButton);
      const b = (await map.boundingBox())!;
      const lo = 0.5 - size / 2, hi = 0.5 + size / 2;
      for (const [x, y] of [[lo, lo], [hi, lo], [hi, hi], [lo, hi], [lo, lo]]) {
        await this.page.mouse.click(b.x + b.width * x, b.y + b.height * y);
        await this.page.waitForTimeout(350);
      }
      await this.page.keyboard.press('Escape'); // close any POI info window
      if (!(await drawingHint.isVisible().catch(() => false))) return;
      await this.page.getByRole('button', { name: 'Cancel', exact: true }).click();
    }
    throw new Error(MESSAGES.polygonNotClosed);
  }

  async extractZipCodes(): Promise<string[]> {
    await this.click(this.el.extractZipsButton);
    await expect(this.page.getByText(MESSAGES.zipCodesFound)).toBeVisible({ timeout: TIMEOUT.save });
    return this.listedZips();
  }

  async listedZips(): Promise<string[]> {
    return (await this.zipChips.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  }

  async removeZip(zip: string) {
    const chip = this.zipChips.filter({ hasText: zip }).first();
    await chip.locator(SELECTOR.zipChipRemove).click();
    await expect(this.zipChips.filter({ hasText: zip })).toHaveCount(0);
  }

  async submit() {
    await this.click(this.el.createButton);
    await this.ctx.network.waitForIdle(this.page);
  }

  async expectSaved() {
    await expect(this.page).not.toHaveURL(URL_PATTERN.serviceAreaForm, { timeout: TIMEOUT.save });
  }

  async expectNotSaved() {
    await expect(this.page).toHaveURL(URL_PATTERN.serviceAreaForm);
  }
}
