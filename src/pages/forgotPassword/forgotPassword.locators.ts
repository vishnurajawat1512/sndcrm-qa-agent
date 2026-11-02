import { elements } from '../../core/element';

export const forgotPasswordLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: 'Forgot password?' }, expectedText: 'Forgot password?' },
  emailInput: { kind: 'input', placeholder: 'Email Address', css: 'input[type=email], input[name=email]', required: true },
  sendResetLinkButton: { kind: 'button', role: { role: 'button', name: 'Send reset link' }, expectedText: 'Send reset link' },
});
