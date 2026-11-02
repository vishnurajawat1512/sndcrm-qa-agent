import { TimesheetsPage } from '../timesheets/TimesheetsPage';

/** "My Timesheet" – the logged-in user's own clock-in/out history; same layout as admin timesheets. */
export class MyTimesheetPage extends TimesheetsPage {
  readonly name = 'MyTimesheet';
  readonly route = '/timesheets';
}
