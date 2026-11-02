import { elements } from '../../core/element';
import { clientFieldSpecs } from '../shared/clientFields.locators';

export const jobFormLocators = elements({
  heading: { kind: 'heading', role: { role: 'heading', name: 'Create New Job' }, expectedText: 'Create New Job' },
  clientSearchInput: { kind: 'combobox', placeholder: /Type client name, company, or email/ },
  ...clientFieldSpecs,
  jobTypeSelect: { kind: 'combobox', placeholder: 'Search and select job type...', required: true },
  jobSourceSelect: { kind: 'combobox', placeholder: 'Search and select job source...', required: true },
  descriptionInput: { kind: 'textarea', css: 'textarea#jobDescription', placeholder: 'Job Description' },
  serviceLocationSelect: { kind: 'combobox', placeholder: /filter service areas|service location/i, required: true, mayBeDisabled: true },
  startDateInput: { kind: 'input', css: 'input[name=startDate]', required: true, probe: false, integrity: false },
  endDateInput: { kind: 'input', css: 'input[name=endDate]', required: true, probe: false, integrity: false },
  startTimeSelect: { kind: 'combobox', xpath: "(//label[contains(.,'Start Time')]/following::button[@role='combobox'])[1]" },
  endTimeSelect: { kind: 'combobox', xpath: "(//label[contains(.,'End Time')]/following::button[@role='combobox'])[1]" },
  teamMemberSelect: { kind: 'combobox', placeholder: /select a team member|select a job type first/i, required: true, mayBeDisabled: true },
  createJobButton: { kind: 'button', css: 'main main button:has-text("Create Job")', role: { role: 'button', name: 'Create Job', exact: true }, expectedText: 'Create Job' },
});
