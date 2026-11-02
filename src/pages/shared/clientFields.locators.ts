/** Address/contact block shared by the client form and the "new client" part of the job form. */
export const clientFieldSpecs = {
  firstNameInput: { kind: 'input' as const, css: 'main input[name=firstName]', label: /First Name/, required: true },
  lastNameInput: { kind: 'input' as const, css: 'main input[name=lastName]', placeholder: 'Last Name' },
  companyInput: { kind: 'input' as const, css: 'main input[name=companyName]', placeholder: 'Company Name' },
  emailInput: { kind: 'input' as const, css: 'main input[name=email]', placeholder: 'Email' },
  phoneInput: { kind: 'input' as const, css: 'main input[name=phone]', placeholder: /^Phone( Number)?$/, required: true },
  addressInput: { kind: 'input' as const, placeholder: /Enter full address/, required: true },
  cityInput: { kind: 'input' as const, placeholder: 'City', required: true, probe: false },
  regionInput: { kind: 'input' as const, placeholder: 'Region (auto-filled)', required: true, probe: false },
  postalCodeInput: { kind: 'input' as const, placeholder: 'Enter postal code', required: true, probe: false },
  countryInput: { kind: 'input' as const, placeholder: 'Country (auto-filled)', required: true, probe: false },
};
