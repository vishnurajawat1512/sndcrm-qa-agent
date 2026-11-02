import { elements } from '../../core/element';

export const serviceAreasLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: 'Service Areas', exact: true }, expectedText: 'Service Areas' },
  addButton: { kind: 'button', role: { role: 'button', name: 'Add Service Area', exact: true }, expectedText: 'Add Service Area' },
  exportCsvButton: { kind: 'button', role: { role: 'button', name: 'Export CSV' } },
  fieldsButton: { kind: 'button', role: { role: 'button', name: 'Fields', exact: true } },
  searchInput: { kind: 'input', css: 'main input#search', placeholder: 'Search...' },
  table: { kind: 'table', css: 'main table', integrity: false },
});
