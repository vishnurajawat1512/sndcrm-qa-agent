import { elements } from '../../core/element';
import { MESSAGES } from '../../support/constants';

export const serviceAreaFormLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: 'Add New Service Area' }, expectedText: 'Add New Service Area' },
  nameInput: { kind: 'input', css: '#name', placeholder: 'Name', xpath: "//input[@name='name']", required: true },
  zipSearchInput: { kind: 'input', placeholder: 'Search for a city or zip code', required: true },
  timezoneSelect: { kind: 'combobox', role: { role: 'combobox', name: /timezone|America\// }, xpath: "//label[contains(.,'Timezone')]/following::button[@role='combobox'][1]", mayBeDisabled: true },
  timezoneHint: { kind: 'text', text: MESSAGES.timezoneHint, integrity: false },
  drawPolygonButton: { kind: 'button', role: { role: 'button', name: /^Draw Polygon/ } },
  clearPolygonsButton: { kind: 'button', role: { role: 'button', name: 'Clear All Polygons' } },
  extractZipsButton: { kind: 'button', role: { role: 'button', name: 'Extract Zip Codes' } },
  zipSectionHeading: { kind: 'heading', role: { role: 'heading', name: 'Zip Codes in Service Area' }, expectedText: 'Zip Codes in Service Area' },
  map: { kind: 'container', role: { role: 'region', name: 'Map' }, integrity: false },
  createButton: { kind: 'button', role: { role: 'button', name: 'Create Service Area' }, css: 'button[type=submit]', expectedText: 'Create Service Area' },
});
