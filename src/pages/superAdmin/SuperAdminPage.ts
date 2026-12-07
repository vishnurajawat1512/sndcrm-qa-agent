import { expect, type Locator } from '@playwright/test';
import { ENV } from '../../../config/env';
import { TIMEOUT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { superAdminLocators } from './superAdmin.locators';

export type SuperAdminSection = 'Dashboard' | 'Franchisees' | 'Phone Numbers' | 'Notifications' | 'Audit Log' | 'Settings';
const SECTION_PATH: Record<SuperAdminSection, string> = {
  Dashboard: 'dashboard',
  Franchisees: 'franchisees',
  'Phone Numbers': 'phone-numbers',
  Notifications: 'notifications',
  'Audit Log': 'audit-log',
  Settings: 'settings',
};

/** Super Admin control panel (/super-admin/*), SCRUM-435. */
export class SuperAdminPage extends BasePage {
  readonly name = 'SuperAdmin';
  readonly route = undefined;
  readonly el = superAdminLocators;
  protected readonly readyElement = undefined;

  get main() {
    return this.page.locator('main').first();
  }

  async openSection(section: SuperAdminSection) {
    await this.page.goto(`${ENV.baseUrl}/super-admin/${SECTION_PATH[section]}`, { waitUntil: 'domcontentloaded' });
    await this.waitForContent();
  }

  async waitForContent() {
    await expect(this.page.getByText('System Control Panel').first()).toBeVisible({ timeout: TIMEOUT.network });
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
    await expect(this.main.getByText(/Loading/i)).toHaveCount(0, { timeout: TIMEOUT.network }).catch(() => undefined);
  }

  async mainText() {
    return (await this.main.innerText()).replace(/[ \t]+/g, ' ');
  }

  /** Number shown above a dashboard card label, e.g. card("Total Franchisees") → 29. */
  async card(label: string) {
    const text = await this.mainText();
    const m = text.match(new RegExp(`(\\d+)\\s*\\n\\s*${label}`));
    if (!m) throw new Error(`Dashboard card "${label}" not found`);
    return Number(m[1]);
  }

  /** "Showing 1-20 of 29 franchisees" → 29; "Showing 16 of 16 numbers" → 16. */
  async listedTotal() {
    const m = (await this.mainText()).match(/Showing\s+(?:\d+\s*-\s*\d+|\d+)\s+of\s+(\d+)/);
    if (!m) throw new Error('No "Showing … of N" line on the page');
    return Number(m[1]);
  }

  rows() {
    return this.main.locator('table tbody tr');
  }

  async column(header: string) {
    const headers = (await this.main.locator('table thead th').allInnerTexts()).map((h) => h.trim());
    const i = headers.indexOf(header);
    if (i < 0) throw new Error(`No "${header}" column: ${headers.join(', ')}`);
    return (await this.rows().locator(`td:nth-child(${i + 1})`).allInnerTexts()).map((t) => t.trim());
  }

  async search(term: string) {
    const box = this.main.getByPlaceholder(/search/i).first();
    await box.fill(term);
    await this.page.waitForTimeout(1200);
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  }

  /** Filter selects (Region / Status / Type …) are native or shadcn selects labelled by a heading. */
  async chooseFilter(label: string, option: string) {
    const native = this.main.locator('select').filter({ has: this.page.locator(`option:text-is("${option}")`) }).first();
    if (await native.count()) {
      await native.selectOption({ label: option });
    } else {
      const combo = this.main.getByRole('combobox').filter({ hasText: new RegExp(`All ${label.toLowerCase()}|${label}`, 'i') }).first();
      await combo.click();
      await this.page.getByRole('option', { name: option, exact: true }).click();
    }
    const apply = this.main.getByRole('button', { name: 'Apply filters' });
    if (await apply.isVisible().catch(() => false)) await apply.click();
    await this.page.waitForTimeout(1200);
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  }

  async clickHeader(header: string) {
    const esc = header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await this.main.locator('table thead th').filter({ hasText: new RegExp(`^${esc}$`) }).getByRole('button').first().click();
    await this.page.waitForTimeout(1200);
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  }

  async openFranchisee(name: string) {
    await this.search(name);
    await this.rows().filter({ hasText: name }).first().getByRole('button', { name: 'Manage' }).click();
    await this.page.waitForURL(/\/super-admin\/franchisees\/[0-9a-f-]{36}/, { timeout: TIMEOUT.network });
    await expect(this.page.getByRole('tab', { name: 'Overview' })).toBeVisible({ timeout: TIMEOUT.network });
  }

  async openTab(tab: string): Promise<Locator> {
    await this.page.getByRole('tab', { name: tab, exact: true }).click();
    const panel = this.page.locator('[role=tabpanel][data-state=active]').first();
    await expect(panel).toBeVisible();
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
    await this.page.waitForTimeout(1000);
    return panel;
  }

  /** Steps of the create wizard and which one is current (aria-current or highlighted). */
  async wizardSteps() {
    const names = ['Account', 'Region', 'Essentials', 'Review'];
    const text = await this.mainText();
    // The current step's form: the account form has the owner fields, the others don't.
    const onAccount = await this.main.locator('input[name=ownerEmail]').isVisible().catch(() => false);
    const headings = (await this.main.locator('h2, h3, legend').allInnerTexts()).map((h) => h.trim());
    const heading = onAccount ? 'Account details' : headings.find((h) => /region|essentials|review/i.test(h)) ?? headings.join(' | ');
    return { names: names.filter((n) => text.includes(n)), heading };
  }

  async fillWizardAccount(v: { name: string; first: string; last: string; email: string }) {
    await this.main.locator('input[name=name]').fill(v.name);
    await this.main.locator('input[name=ownerFirstName]').fill(v.first);
    await this.main.locator('input[name=ownerLastName]').fill(v.last);
    await this.main.locator('input[name=ownerEmail]').fill(v.email);
  }

  async confirmDialog(button: string) {
    const d = this.page.locator('[role=alertdialog], [role=dialog]').filter({ has: this.page.getByRole('button', { name: button, exact: true }) }).last();
    await expect(d).toBeVisible({ timeout: TIMEOUT.visible });
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const title = text.split(/[?.]/)[0].trim();
    await d.getByRole('button', { name: button, exact: true }).click();
    await expect(this.page.getByText(title, { exact: false }).first()).toBeHidden({ timeout: TIMEOUT.visible });
    return text;
  }
}
