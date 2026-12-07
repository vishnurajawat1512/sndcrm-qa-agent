import { expect, type Locator } from '@playwright/test';
import { SELECTOR, TIMEOUT } from '../../support/constants';
import { MessagingPage } from '../messaging/MessagingPage';

export type PhoneSection = 'Calls' | 'Phone numbers' | 'Call masking' | 'Inventory' | 'Blocked & DND';

/** "Phone" in the sidebar – call history, numbers and caller lists; same masking checks as messaging. */
export class CallsPage extends MessagingPage {
  readonly name = 'Calls';
  readonly route = '/calls';

  private get content() {
    return this.page.locator(SELECTOR.pageContent).first();
  }

  /** The franchisee number printed under the "Phone" heading, as 10 digits. */
  async headerNumber() {
    await expect(this.page.getByRole('heading', { level: 1, name: 'Phone' })).toBeVisible({ timeout: TIMEOUT.visible });
    const text = (await this.content.innerText()).replace(/\s+/g, ' ');
    const m = text.match(/Phone \+?1?[\s(]*(\d{3})\)?[\s-]*(\d{3})[\s-]*(\d{4})/);
    if (!m) throw new Error(`No phone number under the Phone heading: ${text.slice(0, 160)}`);
    return `${m[1]}${m[2]}${m[3]}`;
  }

  async openSection(section: PhoneSection) {
    await this.page.getByRole('button', { name: section, exact: true }).click();
    await this.ctx.network.waitForIdle(this.page);
  }

  async callTableHeaders() {
    const headers = this.content.locator('table thead th, table [role=columnheader]');
    await expect(headers.first()).toBeVisible({ timeout: TIMEOUT.visible });
    return (await headers.allInnerTexts()).map((h) => h.trim()).filter(Boolean);
  }

  /** First call row that has the recording controls (Listen / Download / Transcript). */
  recordedCallRow(): Locator {
    return this.content.locator('table tbody tr').filter({ has: this.page.getByRole('button', { name: 'Transcript' }) }).first();
  }

  /** Opens the transcript of the first recorded call and returns its dialog. */
  async openFirstTranscript() {
    const row = this.recordedCallRow();
    await expect(row, 'a call with a recording and transcript').toBeVisible({ timeout: TIMEOUT.visible });
    await row.getByRole('button', { name: 'Transcript' }).click();
    const dialog = this.page.getByRole('dialog', { name: 'Call transcript' });
    await expect(dialog).toBeVisible({ timeout: TIMEOUT.visible });
    await this.ctx.network.waitForIdle(this.page);
    return dialog;
  }

  /** The "Today" tiles at the top of the Calls section. */
  async todayStats() {
    await expect(this.page.getByRole('heading', { name: 'Today' })).toBeVisible({ timeout: TIMEOUT.visible });
    const text = (await this.content.innerText()).replace(/\s+/g, ' ');
    const n = (label: string) => {
      const m = text.match(new RegExp(`(\\d[\\d,]*) ${label}\\b`));
      if (!m) throw new Error(`"${label}" tile not found: ${text.slice(0, 200)}`);
      return Number(m[1].replace(/,/g, ''));
    };
    return { calls: n('Calls'), callers: n('Callers'), missed: n('Missed calls'), active: n('Active Calls') };
  }

  async filterByDepartment(name: string) {
    await this.page.getByRole('combobox', { name: 'Department' }).click();
    await this.page.getByRole('option', { name, exact: true }).click();
    await this.ctx.network.waitForIdle(this.page);
  }

  async departmentOptions() {
    await this.page.getByRole('combobox', { name: 'Department' }).click();
    const options = (await this.page.getByRole('option').allInnerTexts()).map((o) => o.trim());
    await this.page.keyboard.press('Escape');
    return options;
  }

  /** Values of one column of the calls table, by header name. */
  async callColumn(header: string) {
    const headers = await this.callTableHeaders();
    const index = headers.indexOf(header);
    if (index < 0) throw new Error(`No "${header}" column: ${headers.join(', ')}`);
    return (await this.content.locator(`table tbody tr td:nth-child(${index + 1})`).allInnerTexts()).map((v) => v.trim());
  }

  /** Blocked & DND → tab → Add number dialog. */
  async addCallerNumber(tab: 'Blocked callers' | 'Do not call', phone: string, reason: string) {
    await this.openSection('Blocked & DND');
    await this.page.getByRole('tab', { name: tab }).click();
    await this.page.getByRole('button', { name: 'Add number' }).click();
    const dialog = this.page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Phone number' }).fill(phone);
    await dialog.getByRole('textbox', { name: 'Reason (optional)' }).fill(reason);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: TIMEOUT.save });
    await this.ctx.network.waitForIdle(this.page);
  }

  /** Export Calls dialog → current page → CSV when offered (else the default format) → download. */
  async exportCurrentPage() {
    await this.content.getByRole('button', { name: 'Export CSV' }).click();
    const dialog = this.page.getByRole('dialog', { name: 'Export Calls' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('radio', { name: /^Current page/ }).check();
    await dialog.getByRole('combobox').click();
    const csv = this.page.getByRole('option', { name: /csv/i }).first();
    if (await csv.isVisible().catch(() => false)) await csv.click();
    else await this.page.keyboard.press('Escape');
    const download = this.page.waitForEvent('download', { timeout: 60_000 });
    // The first "Download …" button toggles download vs. email; the last one starts the download.
    await dialog.getByRole('button', { name: /^Download/ }).last().click();
    return download;
  }

  /** Blocked & DND → "Blocked callers" or "Do not call" tab, filtered by `term`; returns the visible list text. */
  async callerListText(tab: 'Blocked callers' | 'Do not call', term: string) {
    await this.openSection('Blocked & DND');
    await this.page.getByRole('tab', { name: tab }).click();
    await this.page.getByRole('textbox', { name: 'Search by number, client or reason' }).fill(term);
    await this.ctx.network.waitForIdle(this.page);
    return (await this.content.innerText()).replace(/\s+/g, ' ');
  }
}
