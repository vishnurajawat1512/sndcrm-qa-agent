import { elements } from '../../core/element';

/** Settings → Team Management incl. the "Add Team Member" dialog (`within: 'dialog'`). */
export const teamLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: 'Team', exact: true }, text: 'Manage and add users to your team', expectedText: 'Team' },
  activeMembersTab: { kind: 'tab', role: { role: 'button', name: 'Active members' }, text: 'Active members' },
  invitationsTab: { kind: 'tab', role: { role: 'button', name: 'Invitations' }, text: 'Invitations' },
  addMemberButton: { kind: 'button', role: { role: 'button', name: 'Add Team Member' }, expectedText: 'Add Team Member' },
  searchInput: { kind: 'input', css: 'main input#search', placeholder: 'Search...' },
  // --- dialog
  dialog: { kind: 'container', role: { role: 'dialog' }, integrity: false },
  userTypeButton: { kind: 'button', role: { role: 'button', name: 'User', exact: true }, within: 'dialog' },
  subcontractorTypeButton: { kind: 'button', role: { role: 'button', name: 'Subcontractor', exact: true }, within: 'dialog' },
  emailInput: { kind: 'input', css: '[role=dialog] input[name=email]', placeholder: 'Email Address', within: 'dialog', required: true },
  // name / phone / permission stay disabled until the e-mail is validated
  firstNameInput: { kind: 'input', css: '[role=dialog] input[name=firstName]', placeholder: 'First Name', within: 'dialog', mayBeDisabled: true },
  lastNameInput: { kind: 'input', css: '[role=dialog] input[name=lastName]', placeholder: 'Last Name', within: 'dialog', mayBeDisabled: true },
  phoneInput: { kind: 'input', css: '[role=dialog] input[name=phone]', placeholder: 'Phone Number', within: 'dialog', mayBeDisabled: true },
  permissionSelect: { kind: 'combobox', css: '[role=dialog] button[role=combobox]:has-text("Permission Level")', xpath: "(//*[@role='dialog']//button[@role='combobox'])[2]", within: 'dialog', mayBeDisabled: true },
  // switches render before their labels
  callMaskingSwitch: { kind: 'switch', xpath: "//*[@role='dialog']//*[normalize-space()='Call Masking']/preceding::button[@role='switch'][1]", within: 'dialog' },
  assignableSwitch: { kind: 'switch', xpath: "//*[@role='dialog']//*[normalize-space()='Can Be Assigned to Jobs']/preceding::button[@role='switch'][1]", within: 'dialog' },
  cancelButton: { kind: 'button', role: { role: 'button', name: 'Cancel' }, within: 'dialog' },
  // "Invite User" for users (they log in), "Add Subcontractor" for subcontractors (no login)
  inviteButton: { kind: 'button', role: { role: 'button', name: /^(Invite User|Add Subcontractor)$/ }, within: 'dialog' },
});
