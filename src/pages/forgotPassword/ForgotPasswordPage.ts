import { expect } from '@playwright/test';
import { URL_PATTERN } from '../../support/constants';
import { BasePage } from '../BasePage';
import { forgotPasswordLocators } from './forgotPassword.locators';

/** Public "Forgot password?" page reached from the login form. */
export class ForgotPasswordPage extends BasePage {
  readonly name = 'ForgotPassword';
  readonly route = '//forgot-password';
  readonly el = forgotPasswordLocators;
  protected readonly readyElement = this.el.heading;

  async expectDisplayed() {
    await expect(this.page).toHaveURL(URL_PATTERN.forgotPassword);
    await this.waitForReady();
    await this.expectVisible(this.el.emailInput);
    await this.expectVisible(this.el.sendResetLinkButton);
  }
}
