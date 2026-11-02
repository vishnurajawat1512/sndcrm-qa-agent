import { expect } from '@playwright/test';
import type { ElementDef } from '../../core/element';
import { TIMEOUT, type NavSection } from '../../support/constants';
import { BasePage } from '../BasePage';
import { appShellLocators } from './appShell.locators';

export type { NavSection };

/** Header + sidebar present on every authenticated page (brand logo, navigation, global actions). */
export class AppShell extends BasePage {
  readonly name = 'AppShell';
  readonly route = '';
  readonly el = appShellLocators;
  protected readonly readyElement = this.el.brandLogo;

  private navDef(section: NavSection): ElementDef {
    const key = `nav${section.replace(/ /g, '')}` as keyof typeof this.el;
    return this.el[key];
  }

  async navigate(section: NavSection) {
    await this.click(this.navDef(section));
    await this.ctx.network.waitForIdle(this.page);
  }

  async createNew(what: 'Job' | 'Client') {
    await this.click(this.el.createNewButton);
    await this.click(what === 'Job' ? this.el.createJobMenuItem : this.el.createClientMenuItem);
  }

  /** Types into the header search and returns the result entries (jobs and clients). */
  async globalSearch(term: string): Promise<string[]> {
    await this.type(this.el.globalSearch, term);
    const options = this.page.getByRole('option');
    await options.first().waitFor({ state: 'visible', timeout: TIMEOUT.visible });
    return (await options.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  }

  async expectGlobalSearchResult(term: string, expected: string | RegExp) {
    const results = await this.globalSearch(term);
    const hit = results.some((r) => (typeof expected === 'string' ? r.includes(expected) : expected.test(r)));
    expect(hit, `"${expected}" not among global search results for "${term}":\n${results.join('\n')}`).toBe(true);
  }

  /** Franchisee id from the current URL (/<fid>/dashboard/...). */
  franchiseeFromUrl() {
    return new URL(this.page.url()).pathname.split('/')[1];
  }
}
