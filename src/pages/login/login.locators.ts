import { elements } from '../../core/element';

export const loginLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: 'Login' }, css: 'h1', expectedText: 'Login' },
  emailInput: { kind: 'input', css: '#email', placeholder: 'Email Address', xpath: "//input[@name='email']", required: true },
  passwordInput: { kind: 'input', css: '#password', placeholder: 'Password', xpath: "//input[@type='password']", required: true },
  showPasswordButton: { kind: 'button', role: { role: 'button', name: 'Show password' }, css: 'button[aria-label="Show password"]', integrity: false },
  loginButton: { kind: 'button', role: { role: 'button', name: 'Login', exact: true }, css: 'button[type=submit]', expectedText: 'Login' },
  googleButton: { kind: 'button', role: { role: 'button', name: 'Continue With Google' }, text: 'Continue With Google', expectedText: 'Continue With Google' },
  googleLogo: { kind: 'logo', role: { role: 'img', name: 'Google logo' }, css: 'img[alt="Google logo"]' },
  brandLogo: { kind: 'logo', text: 'Send A Lead', xpath: "//*[normalize-space()='Send A Lead'][not(*)]", expectedText: 'Send A Lead' },
  otpHeading: { kind: 'heading', role: { role: 'heading', name: 'Verify your identity' }, text: 'Verify your identity', integrity: false },
  otpInput: { kind: 'input', placeholder: '6-digit code', css: 'input[autocomplete="one-time-code"]', integrity: false },
  otpVerifyButton: { kind: 'button', role: { role: 'button', name: 'Verify', exact: true }, integrity: false },
  forgotPasswordLink: { kind: 'link', role: { role: 'link', name: 'Forgot password?' }, text: 'Forgot password?', expectedText: 'Forgot password?' },
});
