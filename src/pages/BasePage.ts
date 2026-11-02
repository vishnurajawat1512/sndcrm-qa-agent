import { expect } from '@playwright/test';
import type { Locator, Page } from 'playwright';
import { ENV } from '../../config/env';
import type { ElementDef } from '../core/element';
import type { MemoryGraph } from '../core/memoryGraph';
import type { NetworkRecorder } from '../core/networkRecorder';
import { SmartLocator, type HealEvent } from '../core/smartLocator';
import { SELECTOR, TIMEOUT } from '../support/constants';

/** What every page object needs from the world – keeps pages independent of Cucumber. */
export interface PageContext {
  page: Page;
  memory: MemoryGraph;
  network: NetworkRecorder;
  franchiseeId: () => string;
  onHeal?: (e: HealEvent) => void;
  /** Records that the current scenario used an element (memory graph impact analysis). */
  touch?: (elementId: string) => void;
}

/**
 * POJO-style base page: element definitions live in `el`, behaviour lives in caller methods.
 * All element access goes through the SmartLocator (self-healing + memory).
 */
export abstract class BasePage {
  abstract readonly name: string;
  /** Route under /<franchiseeId>/dashboard, or absolute path starting with "//" for public pages. */
  abstract readonly route?: string;
  abstract readonly el: Record<string, ElementDef>;
  /** Element whose visibility means the page is ready. */
  protected abstract readonly readyElement?: ElementDef;
  private _smart?: SmartLocator;

  constructor(protected readonly ctx: PageContext) {}

  get page() {
    return this.ctx.page;
  }

  get smart() {
    return (this._smart ??= new SmartLocator(this.page, this.name, this.ctx.memory, this.ctx.onHeal));
  }

  url(route = this.route ?? '') {
    return route.startsWith('//') ? `${ENV.baseUrl}${route.slice(1)}` : `${ENV.baseUrl}/${this.ctx.franchiseeId()}/dashboard${route}`;
  }

  async open() {
    await this.page.goto(this.url(), { waitUntil: 'domcontentloaded' });
    await this.waitForReady();
    return this;
  }

  async waitForReady() {
    if (this.readyElement) await this.$(this.readyElement, { timeout: ENV.navigationTimeout });
    await this.ctx.network.waitForIdle(this.page, TIMEOUT.network);
  }

  async isCurrent() {
    return !!this.route && this.page.url().split('?')[0].endsWith(this.route);
  }

  // ---------- element access ----------
  async $(def: ElementDef, opts?: { timeout?: number; allowHidden?: boolean; scope?: Locator }) {
    this.ctx.touch?.(`element:${this.name}.${def.key}`);
    return this.smart.resolve(def, opts);
  }

  async click(def: ElementDef) {
    await (await this.$(def)).click();
  }

  async fill(def: ElementDef, value: string) {
    const loc = await this.$(def);
    await loc.fill(value);
  }

  /** Types char-by-char – needed for autocomplete inputs that react to key events. */
  async type(def: ElementDef, value: string, delay = 60) {
    const loc = await this.$(def);
    await loc.fill('');
    await loc.pressSequentially(value, { delay });
  }

  async text(def: ElementDef) {
    return ((await (await this.$(def)).innerText()) ?? '').trim();
  }

  async value(def: ElementDef) {
    return (await this.$(def)).inputValue();
  }

  async isVisible(def: ElementDef, timeout: number = TIMEOUT.probe) {
    return this.smart.resolve(def, { timeout, heal: false }).then(
      () => true,
      () => false,
    );
  }

  async expectVisible(def: ElementDef) {
    await expect(await this.$(def)).toBeVisible();
  }

  async expectText(def: ElementDef, expected: string | RegExp) {
    await expect(await this.$(def)).toHaveText(expected);
  }

  async expectValue(def: ElementDef, expected: string | RegExp) {
    await expect(await this.$(def)).toHaveValue(expected);
  }

  // ---------- widget helpers (shadcn / radix / cmdk) ----------
  /** Popover content currently open (Radix portals render outside the form). */
  get popover() {
    return this.page.locator(SELECTOR.popover).last();
  }

  /** cmdk / radix searchable combobox: click, optionally type, pick option. */
  async chooseOption(def: ElementDef, option: string | RegExp, search?: string) {
    const trigger = await this.$(def);
    await trigger.click();
    if (search) await trigger.pressSequentially(search, { delay: 40 });
    const opt = this.page.getByRole('option', { name: option }).first();
    await opt.waitFor({ state: 'visible', timeout: ENV.actionTimeout });
    await opt.click();
  }

  /** Native <select> sitting behind a radix Select (hidden select mirrors the value). */
  async selectNative(scope: Locator, index: number, value: string) {
    await scope.locator('select').nth(index).selectOption(value, { force: true });
  }

  /**
   * Address / zip autocomplete rendered as a popover list. Each suggestion's text content is
   * matched against `match` (e.g. /^200 N Spring St\s*Los Angeles, CA, USA$/).
   */
  async pickSuggestion(def: ElementDef, query: string, match: RegExp) {
    await this.type(def, query);
    const items = this.popover.locator(SELECTOR.popoverItems);
    const item = items.filter({ hasText: match }).first();
    await item.waitFor({ state: 'visible', timeout: ENV.actionTimeout });
    await item.click();
    await this.ctx.network.waitForIdle(this.page, TIMEOUT.idle);
  }

  /** react-day-picker style calendar inside a popover. */
  async pickDate(trigger: Locator, date: Date) {
    await trigger.click();
    const cal = this.popover;
    const target = date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    for (let i = 0; i < 12; i++) {
      if ((await cal.innerText()).includes(target)) break;
      await cal.getByRole('button', { name: /next/i }).first().click();
    }
    const day = cal
      .locator('button:not([disabled]):not([class*=outside]), [role=gridcell]:not([data-outside]) button')
      .filter({ hasText: new RegExp(`^${date.getDate()}$`) })
      .first();
    await day.click();
  }

  async expectToast(text: string | RegExp, timeout = ENV.actionTimeout) {
    const toast = this.page.locator(SELECTOR.toast).filter({ hasText: text }).first();
    await expect(toast).toBeVisible({ timeout });
  }

  // ---------- table helpers (list pages) ----------
  get tableRows() {
    return this.page.locator(SELECTOR.mainTableRows);
  }

  async tableHeaders() {
    return (await this.page.locator(SELECTOR.mainTableHeaders).allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  }

  /** Text of one column for every visible row. */
  async columnValues(index: number) {
    return this.tableRows.evaluateAll((rows, i) => rows.map((r) => (r.querySelectorAll('td')[i] as HTMLElement | undefined)?.innerText.trim() ?? ''), index);
  }

  /** Elements included in the UI-integrity sweep for this page. */
  integrityElements(): ElementDef[] {
    const auto = ['input', 'textarea', 'button', 'logo', 'image', 'heading', 'link', 'combobox', 'tab'];
    return Object.values(this.el).filter((d) => (d.integrity ?? auto.includes(d.kind)) && !d.within);
  }
}
