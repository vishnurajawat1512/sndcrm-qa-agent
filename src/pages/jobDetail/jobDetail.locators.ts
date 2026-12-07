import { JOB_STATUSES } from '../../api/sndApi';
import { elements } from '../../core/element';

export const jobDetailLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: /^Job #\d+/ }, xpath: "//h1[starts-with(normalize-space(),'Job #')]" },
  statusSelect: { kind: 'combobox', xpath: "(//h1[starts-with(normalize-space(),'Job #')]/following::button[@role='combobox'])[1]", role: { role: 'combobox', name: new RegExp(`^(${JOB_STATUSES.map((s) => s.label).join('|')})$`) } },
  duplicateButton: { kind: 'button', role: { role: 'button', name: 'Duplicate Job' } },
  firstNameInput: { kind: 'input', css: 'main input[name=firstName]', probe: false },
  lastNameInput: { kind: 'input', css: 'main input[name=lastName]', probe: false },
  phoneInput: { kind: 'input', css: 'main input[name=phoneNumber]', probe: false },
  jobTypeInput: { kind: 'combobox', placeholder: 'Select job type...' },
  jobSourceInput: { kind: 'combobox', placeholder: 'Select job source...' },
  descriptionInput: { kind: 'textarea', css: 'textarea#jobDescription', probe: false },
  startDateInput: { kind: 'input', css: 'input[name=startDate]', probe: false, integrity: false },
  endDateInput: { kind: 'input', css: 'input[name=endDate]', probe: false, integrity: false },
  serviceAreaSelect: { kind: 'combobox', xpath: "(//label[normalize-space()='Service Area']/following::button[@role='combobox'])[1]" },
  techSelect: { kind: 'combobox', xpath: "(//label[normalize-space()='Assign Tech']/following::button[@role='combobox'])[1]" },
  detailsTab: { kind: 'tab', role: { role: 'button', name: /^Details/ } },
  itemsTab: { kind: 'tab', role: { role: 'button', name: /^Items/ } },
  paymentsTab: { kind: 'tab', role: { role: 'button', name: /^Payments/ } },
  attachmentsTab: { kind: 'tab', role: { role: 'button', name: /^Attachments/ } },
  addPaymentButton: { kind: 'button', role: { role: 'button', name: 'Add Payment' }, integrity: false },
  paymentAmountInput: { kind: 'input', css: '[role=dialog] input', role: { role: 'textbox', name: 'Amount' }, integrity: false },
  paymentTypeSelect: { kind: 'combobox', css: '[role=dialog] button[role=combobox]', integrity: false },
  chargeButton: { kind: 'button', role: { role: 'button', name: 'Charge' }, integrity: false },
});
