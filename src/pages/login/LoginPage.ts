import { expect } from '@playwright/test';
import { API_PATH, HTTP, MESSAGES, TIMEOUT, URL_PATTERN } from '../../support/constants';
import { BasePage } from '../BasePage';
import { loginLocators } from './login.locators';

export class LoginPage extends BasePage {
  readonly name = 'Login';
  readonly route = '//login';
  readonly el = loginLocators;
  protected readonly readyElement = this.el.loginButton;

  async fillCredentials(email: string, password: string) {
    await this.fill(this.el.emailInput, email);
    await this.fill(this.el.passwordInput, password);
  }

  /** Submits the form and returns the auth API status (throws a clear error when rate limited). */
  async login(email: string, password: string): Promise<number> {
    await this.fillCredentials(email, password);
    const response = this.page.waitForResponse((r) => r.url().includes(API_PATH.login) && r.request().method() === 'POST', { timeout: TIMEOUT.redirect });
    await this.click(this.el.loginButton);
    const status = (await response).status();
    if (status === HTTP.tooManyRequests) throw new Error(MESSAGES.rateLimited);
    return status;
  }

  /** Submits without waiting for the auth API – client-side validation stops the request. */
  async submit() {
    await this.click(this.el.loginButton);
  }

  async expectLoggedIn() {
    await this.page.waitForURL(URL_PATTERN.dashboard, { timeout: TIMEOUT.redirect });
  }

  async expectLoginRejected() {
    await expect(this.page).toHaveURL(URL_PATTERN.login);
    await expect(this.page.getByText(MESSAGES.loginRejected).first()).toBeVisible({ timeout: TIMEOUT.network });
  }

  async expectValidationMessages(messages: string[]) {
    await expect(this.page).toHaveURL(URL_PATTERN.login);
    for (const m of messages) await expect(this.page.getByText(m, { exact: true })).toBeVisible();
  }

  async togglePasswordVisibility() {
    await this.click(this.el.showPasswordButton);
    return (await this.$(this.el.passwordInput)).getAttribute('type');
  }

  async openForgotPassword() {
    await this.click(this.el.forgotPasswordLink);
  }
}
