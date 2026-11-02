import { expect } from '@playwright/test';
import type { ElementDef } from '../../core/element';
import type { TeamMemberData } from '../../support/payloadBuilder';
import { TIMEOUT } from '../../support/constants';
import { BasePage } from '../BasePage';
import { teamLocators } from './team.locators';

/** Settings → Team Management (/dashboard/teams) incl. the "Add Team Member" dialog. */
export class TeamPage extends BasePage {
  readonly name = 'Team';
  readonly route = '/teams';
  readonly el = teamLocators;
  protected readonly readyElement = this.el.addMemberButton;

  get dialog() {
    return this.page.getByRole('dialog');
  }

  async openAddMember() {
    await this.click(this.el.addMemberButton);
    await expect(this.dialog).toBeVisible();
  }

  private async setSwitch(def: ElementDef, on: boolean) {
    const sw = await this.$(def);
    if (((await sw.getAttribute('aria-checked')) === 'true') !== on) await sw.click();
  }

  /** Types the e-mail and leaves the field so the app validates it. */
  async enterEmail(email: string) {
    await this.fill(this.el.emailInput, email);
    await (await this.$(this.el.emailInput)).press('Tab');
  }

  async fillMember(m: TeamMemberData) {
    await this.click(m.type === 'Subcontractor' ? this.el.subcontractorTypeButton : this.el.userTypeButton);
    await this.enterEmail(m.email);
    // name/phone fields stay disabled until the e-mail has been validated
    await expect(this.dialog.locator('input[name=firstName]')).toBeEnabled({ timeout: TIMEOUT.save });
    await this.fill(this.el.firstNameInput, m.firstName);
    await this.fill(this.el.lastNameInput, m.lastName);
    await this.fill(this.el.phoneInput, m.phone);
    // Subcontractors have a fixed role – the permission level / switches only exist for Users
    if (await this.isVisible(this.el.permissionSelect, TIMEOUT.short)) {
      // Radix Select mirrors a hidden native <select>; selecting on it is the most stable path.
      const native = this.dialog.locator('select').filter({ has: this.page.locator(`option[value="${m.roleId}"]`) });
      if (await native.count()) await native.first().selectOption(m.roleId, { force: true });
      else await this.chooseOption(this.el.permissionSelect, new RegExp(`^${m.roleId}$`, 'i'));
    }
    if (await this.isVisible(this.el.callMaskingSwitch, TIMEOUT.tiny)) await this.setSwitch(this.el.callMaskingSwitch, m.callMasking);
    if (await this.isVisible(this.el.assignableSwitch, TIMEOUT.tiny)) await this.setSwitch(this.el.assignableSwitch, m.canBeAssignedToJobs);
  }

  async invite(m: TeamMemberData) {
    await this.openAddMember();
    await this.fillMember(m);
    await this.click(this.el.inviteButton);
    await expect(this.dialog).toBeHidden({ timeout: TIMEOUT.save });
  }

  async cancelDialog() {
    await this.click(this.el.cancelButton);
    await expect(this.dialog).toBeHidden();
  }

  /** Member details stay locked until a valid e-mail has been entered. */
  async expectMemberDetailsLocked() {
    for (const name of ['firstName', 'lastName', 'phone']) await expect(this.dialog.locator(`input[name=${name}]`)).toBeDisabled();
  }

  async openInvitations() {
    await this.click(this.el.invitationsTab);
    await this.ctx.network.waitForIdle(this.page);
  }

  async expectInvitation(email: string) {
    await this.openInvitations();
    await expect(this.page.getByText(email, { exact: true }).first()).toBeVisible({ timeout: TIMEOUT.visible });
  }

  async search(term: string) {
    await this.fill(this.el.searchInput, term);
    await this.ctx.network.waitForIdle(this.page);
  }

  async expectMemberListed(nameOrEmail: string) {
    if (await this.isVisible(this.el.activeMembersTab, TIMEOUT.short)) await this.click(this.el.activeMembersTab);
    await this.search(nameOrEmail);
    await expect(this.page.getByText(nameOrEmail).first()).toBeVisible({ timeout: TIMEOUT.visible });
  }
}
