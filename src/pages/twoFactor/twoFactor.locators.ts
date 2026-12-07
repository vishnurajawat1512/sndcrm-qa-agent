import { elements } from '../../core/element';

/**
 * SMS two-factor authentication (SCRUM-282 / SCRUM-290), which appears in four places:
 * the dashboard banner, the avatar ("profile") menu, the enrolment / change-phone / disable dialogs,
 * and Security Settings on a member's Teams page.
 */
export const twoFactorLocators = elements({
  banner: { kind: 'container', text: 'Protect your account with SMS 2FA', integrity: false },
  bannerEnableButton: { kind: 'button', role: { role: 'button', name: 'Enable 2FA', exact: true }, integrity: false },
  bannerDismissButton: { kind: 'button', role: { role: 'button', name: 'Dismiss 2FA reminder' }, css: 'button[aria-label="Dismiss 2FA reminder"]', integrity: false },
  dialog: { kind: 'container', role: { role: 'dialog' }, css: '[role=dialog]', integrity: false },
  phoneInput: { kind: 'input', css: '[role=dialog] input[type=tel], [role=dialog] input[name=phone]', within: 'dialog', integrity: false },
  sendCodeButton: { kind: 'button', role: { role: 'button', name: 'Send code', exact: true }, within: 'dialog', integrity: false },
  cancelButton: { kind: 'button', role: { role: 'button', name: 'Cancel', exact: true }, within: 'dialog', integrity: false },
  memberPhoneInput: { kind: 'input', css: 'main input[name=phone]', integrity: false },
  changePhoneButton: { kind: 'button', role: { role: 'button', name: 'Change phone', exact: true }, integrity: false },
  disable2faButton: { kind: 'button', role: { role: 'button', name: 'Disable 2FA', exact: true }, integrity: false },
});
