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

  /** Like globalSearch, but an empty result is valid (used to prove something is NOT found). */
  async globalSearchAllowingNone(term: string): Promise<string[]> {
    await this.type(this.el.globalSearch, term);
    await this.ctx.network.waitForIdle(this.page);
    const options = this.page.getByRole('option');
    await options.first().waitFor({ state: 'visible', timeout: TIMEOUT.visible }).catch(() => undefined);
    return (await options.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  }

  async expectGlobalSearchResult(term: string, expected: string | RegExp) {
    const results = await this.globalSearch(term);
    const hit = results.some((r) => (typeof expected === 'string' ? r.includes(expected) : expected.test(r)));
    expect(hit, `"${expected}" not among global search results for "${term}":\n${results.join('\n')}`).toBe(true);
  }

  async switchFranchisee(currentName: string, currentRole: string, targetName: string, targetRole: string, targetId: string) {
    const openNavigation = this.page.getByRole('button', { name: 'Open navigation menu', exact: true });
    if (await openNavigation.isVisible()) await openNavigation.click();

    const currentProfile = this.page.getByRole('button').filter({ hasText: currentName }).filter({ hasText: currentRole }).first();
    await expect(currentProfile, `Current franchisee profile "${currentName}" (${currentRole})`).toBeVisible();
    await currentProfile.click();

    const dialog = this.page.getByRole('dialog');
    const target = dialog.getByRole('button').filter({ hasText: targetName }).filter({ hasText: targetRole });
    await expect(target, `Membership "${targetName}" (${targetRole}) must be available to this user`).toHaveCount(1);
    // The app re-reads the session (/api/auth/me) after switching; a reload before that completes
    // drops the user back on the login page, so wait for it before callers navigate.
    const sessionApplied = this.page.waitForResponse(
      (r) => r.url().includes('/api/auth/me') && r.request().method() === 'GET' && r.status() === 200,
      { timeout: TIMEOUT.visible },
    );
    await target.click();
    await this.page.waitForURL(new RegExp(`/${targetId}/dashboard(?:/|$)`), { timeout: TIMEOUT.visible });
    await sessionApplied;

    const reopenedNavigation = this.page.getByRole('button', { name: 'Open navigation menu', exact: true });
    if (await reopenedNavigation.isVisible()) await reopenedNavigation.click();
    const selectedProfile = this.page.getByRole('button').filter({ hasText: targetName }).filter({ hasText: targetRole }).first();
    await expect(selectedProfile, `Selected franchisee profile "${targetName}" (${targetRole})`).toBeVisible();
  }

  async expectSelectedFranchisee(name: string, role: string) {
    const openNavigation = this.page.getByRole('button', { name: 'Open navigation menu', exact: true });
    if (await openNavigation.isVisible()) await openNavigation.click();
    const selectedProfile = this.page.getByRole('button').filter({ hasText: name }).filter({ hasText: role }).first();
    await expect(selectedProfile, `Selected franchisee profile "${name}" (${role})`).toBeVisible();
  }

  /** Franchisee id from the current URL (/<fid>/dashboard/...). */
  franchiseeFromUrl() {
    return new URL(this.page.url()).pathname.split('/')[1];
  }
}
