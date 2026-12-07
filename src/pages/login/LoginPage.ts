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
    await Promise.race([
      this.page.waitForURL(URL_PATTERN.dashboard, { timeout: TIMEOUT.redirect }),
      this.page.getByRole('heading', { name: 'Verify your identity' }).waitFor({ timeout: TIMEOUT.redirect }),
    ]);
    if (await this.onOtpScreen()) await this.waitForHumanOtp();
    await this.page.waitForURL(URL_PATTERN.dashboard, { timeout: TIMEOUT.redirect });
  }

  /** Two-factor screen ("Verify your identity … code we sent to +91••••••0438"). */
  async onOtpScreen() {
    return this.page.getByRole('heading', { name: 'Verify your identity' }).isVisible().catch(() => false);
  }

  /** "Enter the 6-digit code we sent to +91••••••0438." */
  async otpPrompt() {
    return (await this.page.getByText(/code we sent to/i).first().innerText()).trim();
  }

  async enterOtp(code: string) {
    await this.fill(this.el.otpInput, code);
    await this.click(this.el.otpVerifyButton);
  }

  /**
   * The account has 2FA on and the code went to a real phone. With OTP_MODE=manual and a visible
   * browser, wait for a person to type the code; otherwise stop instead of sending more SMS codes.
   */
  async waitForHumanOtp() {
    const prompt = await this.otpPrompt().catch(() => 'Verify your identity');
    if (process.env.OTP_MODE !== 'manual' || process.env.HEADLESS !== 'false') {
      throw new Error(
        `This account has two-factor authentication on (${prompt}). Re-use a saved session (.auth/*.storage.json) or run with HEADLESS=false OTP_MODE=manual and type the code in the browser.`,
      );
    }
    const seconds = Number(process.env.OTP_WAIT_SECONDS ?? 180);
    console.log(`\n>>> ${prompt} Type the code in the browser window (waiting ${seconds}s)…\n`);
    await this.page.waitForURL((u) => !/\/login|\/verify|2fa/i.test(u.pathname), { timeout: seconds * 1000 });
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
