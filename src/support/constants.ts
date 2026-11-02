/**
 * Every constant used by page objects and steps. Re-exported (and exposed as `this.constants`) by the
 * commonWorld; kept in its own module because page objects import it and the commonWorld imports the
 * page objects – defining the values inside commonWorld.ts would create a circular import.
 */

/** Waits in ms. Navigation / action defaults live in config/env.ts (NAV_TIMEOUT, ACTION_TIMEOUT). */
export const TIMEOUT = {
  tiny: 1_000,
  short: 2_000,
  probe: 3_000,
  idle: 5_000,
  network: 10_000,
  visible: 15_000,
  save: 20_000,
  redirect: 30_000,
} as const;

/** Routes under /<franchiseeId>/dashboard; "//" prefix = public route from the site root. */
export const ROUTES = {
  login: '//login',
  forgotPassword: '//forgot-password',
  home: '',
  schedule: '/schedule',
  calls: '/calls',
  messaging: '/messaging',
  jobs: '/jobs',
  jobForm: '/jobs/new-jobs',
  clients: '/clients',
  clientForm: '/clients/new-clients',
  myTimesheet: '/timesheets',
  timesheets: '/settings/timesheets',
  serviceAreas: '/settings/service-areas',
  serviceAreaForm: '/settings/service-areas/new-service-area',
  team: '/teams',
  reports: '/reports',
} as const;

export type NavSection = 'Home' | 'Schedule' | 'Phone' | 'Messaging' | 'Jobs' | 'Clients' | 'My Timesheet' | 'Timesheets' | 'Service Areas' | 'Reports';

/** Sidebar entry → route it opens. */
export const NAV_ROUTES: Record<NavSection, string> = {
  Home: ROUTES.home,
  Schedule: ROUTES.schedule,
  Phone: ROUTES.calls,
  Messaging: ROUTES.messaging,
  Jobs: ROUTES.jobs,
  Clients: ROUTES.clients,
  'My Timesheet': ROUTES.myTimesheet,
  Timesheets: ROUTES.timesheets,
  'Service Areas': ROUTES.serviceAreas,
  Reports: ROUTES.reports,
};

/** URL fragments / patterns the app navigates to. */
export const URL_PATTERN = {
  dashboard: /\/dashboard/,
  login: /\/login/,
  dashboardOrLogin: /\/dashboard|\/login/,
  forgotPassword: /\/forgot-password$/,
  clientForm: /new-clients/,
  serviceAreaForm: /new-service-area/,
  jobDetail: /\/jobs\/(\d+)/,
} as const;

export const API_PATH = {
  login: '/api/auth/login',
} as const;

export const HTTP = {
  tooManyRequests: 429,
} as const;

/** Copy shown by the app (validation, empty states, feedback). */
export const MESSAGES = {
  noResults: 'No results.',
  invalidEmail: 'Please enter a valid email address',
  passwordRequired: 'Password is required',
  passwordTooShort: 'Password must be at least 4 characters',
  loginRejected: /invalid|incorrect|wrong|not found|failed|too many/i,
  duplicatePhone: /already (exists|in use|registered)|duplicate|unique/i,
  phoneRequired: /phone.*(required|is required)|required/i,
  zipCodesFound: /Found \d+ zip codes?/,
  timezoneHint: /determined from the zip code/i,
  polygonDrawingHint: /click the first point to close/i,
  statusConfirm: /confirm|yes|save|update|close job|done|continue/i,
  rateLimited: 'Login API rate-limited (HTTP 429) – wait a few minutes; cached sessions in .auth/ avoid this.',
  polygonNotClosed: 'Could not close the polygon on the map (clicks kept landing on map POIs)',
  missingTechnician: 'Set TEST_TECHNICIAN in .env to an active, assignable technician',
} as const;

/** Shared DOM selectors that are not tied to one page's element definitions. */
export const SELECTOR = {
  popover: '[data-radix-popper-content-wrapper]',
  popoverItems: '[data-slot=popover-content] > div, [data-slot=popover-content] > div > div, [role=option], .pac-item',
  toast: '[data-sonner-toast], [role=status], [role=alert]',
  tableRows: 'tbody tr',
  mainTableRows: 'main table tbody tr',
  mainTableHeaders: 'main table thead th',
  pageContent: 'main main',
  zipChipRemove: 'button[title="Remove zip code"]',
  timeOption: '12:15 AM',
} as const;

/** Job-list column positions (0 = row checkbox). */
export const JOBS_TABLE = { statusColumn: 2 } as const;

export const TEXT = {
  /** Schedule job card aria-label separator between start and end time. */
  timeRangeSeparator: ' – ',
  /** "Assign Team Member" options look like "Ashish Sarmah (3 left)". */
  capacityHint: /\((\d+) left\)/,
  /** Matches US phone numbers in rendered text (masking checks). */
  phoneNumber: /(?:\+?1[\s-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g,
} as const;

/** Business rules the tests assert. */
export const RULES = {
  /** Timesheet entries longer than this usually mean a missed clock-out. */
  suspiciousShiftHours: 24,
  /** Allowed rounding difference for timesheet cost in dollars. */
  costTolerance: 0.02,
  /** Pages the schedule pages forward when looking for a job. */
  schedulePagesToSearch: 3,
  /** Rows read from a table at most. */
  tableRowLimit: 50,
  /** Polygon sizes (fraction of the map) tried when drawing a service area. */
  polygonSizes: [0.3, 0.22, 0.38],
} as const;

/** Search term guaranteed to match nothing. */
export const NO_MATCH_SEARCH = 'zz-qa-no-match-zz';
