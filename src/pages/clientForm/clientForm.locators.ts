import { elements } from '../../core/element';
import { clientFieldSpecs } from '../shared/clientFields.locators';

export const clientFormLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: 'Add New Client' }, expectedText: 'Add New Client' },
  ...clientFieldSpecs,
  secondaryPhoneInput: { kind: 'input', css: 'main input[name=secondaryPhone]', placeholder: 'Secondary Phone' },
  adSourceSelect: { kind: 'combobox', xpath: "(//*[normalize-space()='Ad Source *' or normalize-space()='Ad Source']/following::button[@role='combobox'])[1]", text: 'Select Ad Source', required: true },
  serviceLocationSelect: { kind: 'combobox', placeholder: 'Search and select service location...', required: true },
  saveButton: { kind: 'button', role: { role: 'button', name: 'Save Client' }, css: 'main button[type=submit]', expectedText: 'Save Client' },
});
