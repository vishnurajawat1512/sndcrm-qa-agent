import { elements } from '../../core/element';

export const clientsLocators = elements({
  createClientButton: { kind: 'button', css: 'main main button:has-text("Create Client")', role: { role: 'button', name: 'Create Client', exact: true }, expectedText: 'Create Client' },
  searchInput: { kind: 'input', css: 'main main input#search:visible', placeholder: /^Search\s*$/ },
  exportCsvButton: { kind: 'button', role: { role: 'button', name: 'Export CSV' } },
  table: { kind: 'table', css: 'main table', integrity: false },
});
