import { elements } from '../../core/element';

/** Header + sidebar present on every authenticated page. */
export const appShellLocators = elements({
  brandLogo: { kind: 'logo', role: { role: 'heading', name: 'Send A Lead', exact: true }, xpath: "//h1[normalize-space()='Send A Lead']", expectedText: 'Send A Lead' },
  collapseSidebar: { kind: 'button', role: { role: 'button', name: 'Collapse sidebar' } },
  createNewButton: { kind: 'button', role: { role: 'button', name: 'Create new', exact: true }, expectedText: 'Create new' },
  notificationsButton: { kind: 'button', role: { role: 'button', name: 'Notifications' } },
  globalSearch: { kind: 'input', placeholder: 'Search jobs, clients, technicians, notes...', role: { role: 'combobox' } },
  profileMenu: { kind: 'button', role: { role: 'button', name: /SND CRM/ }, integrity: false },
  navHome: { kind: 'link', role: { role: 'link', name: 'Home', exact: true }, expectedText: 'Home' },
  navSchedule: { kind: 'link', role: { role: 'link', name: 'Schedule', exact: true }, expectedText: 'Schedule' },
  navPhone: { kind: 'link', role: { role: 'link', name: 'Phone', exact: true }, expectedText: 'Phone' },
  navMessaging: { kind: 'link', role: { role: 'link', name: 'Messaging', exact: true }, expectedText: 'Messaging' },
  navJobs: { kind: 'link', role: { role: 'link', name: 'Jobs', exact: true }, expectedText: 'Jobs' },
  navClients: { kind: 'link', role: { role: 'link', name: 'Clients', exact: true }, expectedText: 'Clients' },
  navMyTimesheet: { kind: 'link', role: { role: 'link', name: 'My Timesheet', exact: true }, expectedText: 'My Timesheet' },
  navTimesheets: { kind: 'link', role: { role: 'link', name: 'Timesheets', exact: true }, expectedText: 'Timesheets' },
  navServiceAreas: { kind: 'link', role: { role: 'link', name: 'Service Areas', exact: true }, expectedText: 'Service Areas' },
  navReports: { kind: 'link', role: { role: 'link', name: 'Reports', exact: true }, expectedText: 'Reports' },
  createJobMenuItem: { kind: 'button', role: { role: 'button', name: 'Create Job', exact: true }, integrity: false },
  createClientMenuItem: { kind: 'button', role: { role: 'button', name: 'Create Client', exact: true }, integrity: false },
});
