import { elements } from '../../core/element';

/** Super Admin control panel. Most checks read tables and cards by text (see SuperAdminPage). */
export const superAdminLocators = elements({
  panelTitle: { kind: 'text', text: 'System Control Panel', integrity: false },
  createFranchiseeButton: { kind: 'button', role: { role: 'button', name: 'Create Franchisee' }, integrity: false },
  exportCsvButton: { kind: 'button', role: { role: 'button', name: 'Export CSV' }, integrity: false },
});
