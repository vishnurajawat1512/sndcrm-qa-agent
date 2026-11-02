import { elements } from '../../core/element';

export const scheduleLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: 'Scheduling' }, expectedText: 'Scheduling' },
  technicianFilter: { kind: 'combobox', css: '#scheduling-technician', label: 'Technician' },
  jobTypeFilter: { kind: 'combobox', css: '#scheduling-job-type', label: 'Job Type' },
  statusFilter: { kind: 'combobox', css: '#scheduling-status', label: 'Job Status' },
  serviceAreaFilter: { kind: 'combobox', css: '#scheduling-service-area', label: 'Service Area' },
  clearFiltersButton: { kind: 'button', role: { role: 'button', name: 'Clear all' }, mayBeDisabled: true },
  todayButton: { kind: 'button', role: { role: 'button', name: 'Today', exact: true } },
  prevButton: { kind: 'button', role: { role: 'button', name: 'Previous' } },
  nextButton: { kind: 'button', role: { role: 'button', name: 'Next' } },
  jumpToDateButton: { kind: 'button', role: { role: 'button', name: 'Jump to date' } },
  dayViewButton: { kind: 'button', role: { role: 'button', name: 'Day', exact: true } },
  weekViewButton: { kind: 'button', role: { role: 'button', name: 'Week', exact: true } },
  monthViewButton: { kind: 'button', role: { role: 'button', name: 'Month', exact: true } },
});
