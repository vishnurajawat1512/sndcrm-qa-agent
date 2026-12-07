import type { BasePage, PageContext } from './BasePage';
import { AppShell } from './appShell/AppShell';
import { CallsPage } from './calls/CallsPage';
import { ClientFormPage } from './clientForm/ClientFormPage';
import { ClientsPage } from './clients/ClientsPage';
import { ForgotPasswordPage } from './forgotPassword/ForgotPasswordPage';
import { JobDetailPage } from './jobDetail/JobDetailPage';
import { JobFormPage } from './jobForm/JobFormPage';
import { JobsPage } from './jobs/JobsPage';
import { LoginPage } from './login/LoginPage';
import { MessagingPage } from './messaging/MessagingPage';
import { MyTimesheetPage } from './myTimesheet/MyTimesheetPage';
import { ReportsPage } from './reports/ReportsPage';
import { SchedulePage } from './schedule/SchedulePage';
import { ServiceAreaFormPage } from './serviceAreaForm/ServiceAreaFormPage';
import { ServiceAreasPage } from './serviceAreas/ServiceAreasPage';
import { TeamPage } from './team/TeamPage';
import { TimesheetsPage } from './timesheets/TimesheetsPage';
import { TwoFactorPage } from './twoFactor/TwoFactorPage';
import { SuperAdminPage } from './superAdmin/SuperAdminPage';

/**
 * Registry of every page object – used by the commonWorld and by the MCP agent.
 * One folder per page: `<page>/<page>.locators.ts` (element definitions) + `<page>/<Name>Page.ts` (caller functions).
 */
export const PAGES = {
  login: LoginPage,
  forgotPassword: ForgotPasswordPage,
  shell: AppShell,
  serviceAreas: ServiceAreasPage,
  serviceAreaForm: ServiceAreaFormPage,
  team: TeamPage,
  clients: ClientsPage,
  clientForm: ClientFormPage,
  jobs: JobsPage,
  jobForm: JobFormPage,
  jobDetail: JobDetailPage,
  timesheets: TimesheetsPage,
  myTimesheet: MyTimesheetPage,
  schedule: SchedulePage,
  messaging: MessagingPage,
  calls: CallsPage,
  reports: ReportsPage,
  twoFactor: TwoFactorPage,
  superAdmin: SuperAdminPage,
};

export type PageKey = keyof typeof PAGES;
export type PageMap = { [K in PageKey]: InstanceType<(typeof PAGES)[K]> };

/** Resolve "Job Form", "jobForm" or "JobForm" to a page key. */
export function pageKey(name: string): PageKey {
  const n = name.replace(/[\s_-]/g, '').toLowerCase();
  const key = (Object.keys(PAGES) as PageKey[]).find((k) => k.toLowerCase() === n || k.toLowerCase() === n.replace(/page$/, ''));
  if (key) return key;
  throw new Error(`Unknown page "${name}". Known: ${Object.keys(PAGES).join(', ')}`);
}

export function createPage(name: string, ctx: PageContext): BasePage {
  return new PAGES[pageKey(name)](ctx);
}
