import { expect, type Locator } from '@playwright/test';
import { TIMEOUT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { twoFactorLocators } from './twoFactor.locators';

export type TwoFactorDialog = 'enable' | 'change phone' | 'disable';

const DIALOG_TITLE: Record<TwoFactorDialog, RegExp> = {
  enable: /Enable SMS two-factor authentication/,
  'change phone': /Change 2FA phone number/,
  disable: /Disable SMS two-factor authentication/,
};

/**
 * SMS two-factor authentication UI. Nothing here sends a code unless `sendCode()` is called;
 * opening and cancelling dialogs is safe (no request is made until "Send code").
 */
export class TwoFactorPage extends BasePage {
  readonly name = 'TwoFactor';
  readonly route = undefined;
  readonly el = twoFactorLocators;
  protected readonly readyElement = undefined;

  get bannerLocator() {
    return this.page.getByText('Protect your account with SMS 2FA').first();
  }

  async bannerVisible() {
    return this.bannerLocator.isVisible().catch(() => false);
  }

  /** Text of the banner ("Protect your account with SMS 2FA …"). */
  async bannerText() {
    return (await this.bannerLocator.locator('xpath=ancestor::div[.//button][1]').innerText()).replace(/\s+/g, ' ').trim();
  }

  async openFromBanner() {
    await this.page.getByRole('button', { name: 'Enable 2FA', exact: true }).first().click();
    return this.dialog('enable');
  }

  async dismissBanner() {
    await this.page.getByRole('button', { name: 'Dismiss 2FA reminder' }).click();
    await expect(this.bannerLocator).toBeHidden({ timeout: TIMEOUT.visible });
  }

  /** Avatar button at the top right, which opens the profile menu. */
  async openProfileMenu() {
    await this.page.getByRole('button', { name: /^[A-Z]$/ }).last().click();
    const menu = this.page.locator('[data-radix-popper-content-wrapper]').last();
    await expect(menu).toBeVisible({ timeout: TIMEOUT.visible });
    return menu;
  }

  /** Lines of the avatar menu (name, e-mail, role, actions). */
  async profileMenuItems() {
    const menu = await this.openProfileMenu();
    const items = (await menu.innerText()).split('\n').map((s) => s.trim()).filter(Boolean);
    await this.page.keyboard.press('Escape');
    return items;
  }

  async openFromProfileMenu() {
    const menu = await this.openProfileMenu();
    await menu.getByRole('button', { name: 'Enable 2FA', exact: true }).click();
    return this.dialog('enable');
  }

  async dialog(kind: TwoFactorDialog): Promise<Locator> {
    const d = this.page.getByRole('dialog').filter({ hasText: DIALOG_TITLE[kind] }).first();
    await expect(d, `"${kind}" 2FA dialog`).toBeVisible({ timeout: TIMEOUT.visible });
    return d;
  }

  /** Text, inputs and buttons of the open dialog (phone digits masked except the last 4). */
  async describeDialog(kind: TwoFactorDialog) {
    const d = await this.dialog(kind);
    const inputs = await d.locator('input').evaluateAll((es) =>
      es.map((e) => ({ label: e.closest('div')?.parentElement?.querySelector('label')?.textContent?.trim() ?? '', value: (e as HTMLInputElement).value, disabled: (e as HTMLInputElement).disabled })),
    );
    const buttons = (await d.getByRole('button').allInnerTexts()).map((b) => b.trim()).filter(Boolean);
    return { text: (await d.innerText()).replace(/\s+/g, ' ').trim(), inputs, buttons };
  }

  async cancelDialog(kind: TwoFactorDialog) {
    const d = await this.dialog(kind);
    await d.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(d).toBeHidden({ timeout: TIMEOUT.visible });
  }

  async setDialogPhone(phone: string) {
    const d = await this.dialog('enable');
    const input = d.locator('input').nth(1);
    await input.fill(phone);
  }

  /** Clicks "Send code" - this texts a real code when the number is valid. */
  async sendCode(kind: TwoFactorDialog) {
    const d = await this.dialog(kind);
    await d.getByRole('button', { name: 'Send code', exact: true }).click();
  }

  // ------------------------------------------------------------- Teams > member > Security Settings

  async openMember(emailOrName: string) {
    await this.page.goto(this.url('/teams'), { waitUntil: 'domcontentloaded' });
    const search = this.page.locator('main input#search');
    await search.waitFor({ timeout: TIMEOUT.visible });
    await search.fill(emailOrName);
    const row = this.page.getByRole('row').filter({ hasText: emailOrName }).first();
    await expect(row).toBeVisible({ timeout: TIMEOUT.visible });
    // The member's name is the link to their page.
    const link = row.getByRole('link').first();
    if (await link.count()) await link.click();
    else await row.locator('td').nth(1).locator('*').last().click();
    await this.page.waitForURL(/\/teams\/[0-9a-f-]{36}/, { timeout: TIMEOUT.visible });
    await expect(this.page.getByText('Two-factor authentication').first()).toBeVisible({ timeout: TIMEOUT.visible });
  }

  /** Security Settings on a member page: 2FA state, phone lock and the actions offered. */
  async memberSecurity() {
    const phone = this.page.locator('main input[name=phone]').first();
    const body = (await this.page.locator('main main, main').first().innerText()).replace(/\s+/g, ' ');
    const twoFa = body.match(/Two-factor authentication\s+(Not enabled|Enabled|Disable 2FA|Enable 2FA)/)?.[1] ?? 'unknown';
    return {
      twoFactor: twoFa === 'Disable 2FA' ? 'Enabled' : twoFa,
      phoneReadOnly: await phone.evaluate((e) => (e as HTMLInputElement).readOnly || (e as HTMLInputElement).disabled),
      phoneLast4: (await phone.inputValue()).replace(/\D/g, '').slice(-4),
      lockMessage: body.match(/Phone number is locked[^.]*\.[^.]*\./)?.[0],
      changePhone: await this.page.getByRole('button', { name: 'Change phone', exact: true }).isVisible(),
      disable2fa: await this.page.getByRole('button', { name: 'Disable 2FA', exact: true }).isVisible(),
    };
  }

  async openMemberDialog(kind: Exclude<TwoFactorDialog, 'enable'>) {
    await this.page.getByRole('button', { name: kind === 'change phone' ? 'Change phone' : 'Disable 2FA', exact: true }).click();
    return this.dialog(kind);
  }

  /** Types into the locked phone field and reports whether the value changed. */
  async tryTypingPhone(digits: string) {
    const phone = this.page.locator('main input[name=phone]').first();
    const before = await phone.inputValue();
    await phone.click();
    await this.page.keyboard.press('End');
    await this.page.keyboard.type(digits);
    const after = await phone.inputValue();
    if (after !== before) await phone.fill(before);
    return { before, after, changed: after !== before };
  }
}
