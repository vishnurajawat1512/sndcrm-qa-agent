import { elements } from '../../core/element';

export const timesheetsLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: /Timesheet/ }, expectedText: /Timesheet/ },
  manualEntryButton: { kind: 'button', role: { role: 'button', name: 'Manual Entry', exact: true } },
  entriesTab: { kind: 'tab', role: { role: 'button', name: 'Entries', exact: true } },
  reportsTab: { kind: 'tab', role: { role: 'button', name: 'Reports', exact: true } },
  ratesTab: { kind: 'tab', role: { role: 'button', name: 'Rates', exact: true } },
  searchInput: { kind: 'input', css: 'main input#search', placeholder: /Notes, employee/ },
  dateRangeButton: { kind: 'button', role: { role: 'button', name: 'Date range' } },
  table: { kind: 'table', css: 'main table', integrity: false },
});
