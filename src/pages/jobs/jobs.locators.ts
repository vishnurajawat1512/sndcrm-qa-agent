import { elements } from '../../core/element';

export const jobsLocators = elements({
  createJobButton: { kind: 'button', css: 'main main button:has-text("Create Job")', role: { role: 'button', name: 'Create Job', exact: true }, expectedText: 'Create Job' },
  searchInput: { kind: 'input', css: 'main main input#search:visible', placeholder: /^Search\s*$/ },
  filterInput: { kind: 'input', placeholder: 'Filter results...' },
  dateRangeSelect: { kind: 'combobox', css: 'main main button[role=combobox]:has-text("time"), main main button[role=combobox]:has-text("week")', text: 'All time' },
  exportCsvButton: { kind: 'button', role: { role: 'button', name: 'Export CSV' } },
  nextPageButton: { kind: 'button', role: { role: 'button', name: 'Go to next page' }, integrity: false },
  pageIndicator: { kind: 'text', text: /^Page \d+ of \d+$/, integrity: false },
  table: { kind: 'table', css: 'main table', integrity: false },
});
