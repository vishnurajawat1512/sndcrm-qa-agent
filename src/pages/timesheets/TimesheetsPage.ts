import { RULES } from '../../support/constants';
import { BasePage } from '../BasePage';
import { timesheetsLocators } from './timesheets.locators';

export type TimesheetTab = 'Entries' | 'Reports' | 'Rates';

/** Admin timesheets (Settings → Timesheets). */
export class TimesheetsPage extends BasePage {
  readonly name: string = 'Timesheets';
  readonly route: string = '/settings/timesheets';
  readonly el = timesheetsLocators;
  protected readonly readyElement = this.el.table;

  async openTab(tab: TimesheetTab) {
    await this.click(tab === 'Entries' ? this.el.entriesTab : tab === 'Reports' ? this.el.reportsTab : this.el.ratesTab);
    await this.ctx.network.waitForIdle(this.page);
  }

  /** "2h 30m 18s" → hours. The app bills whole minutes, so seconds are ignored. */
  static hours(duration: string) {
    const n = (re: RegExp) => Number(duration.match(re)?.[1] ?? 0);
    return n(/(\d+(?:\.\d+)?)\s*h/) + n(/(\d+)\s*m(?!s)/) / 60;
  }

  /** Entries longer than `maxHours` – usually a missed clock-out that needs review. */
  async suspiciousEntries(maxHours: number = RULES.suspiciousShiftHours) {
    return (await this.rows()).filter((r) => r.Duration && TimesheetsPage.hours(r.Duration) > maxHours);
  }

  /**
   * Cost must equal Duration × hourly Rate (rounded to cents) for every completed entry with a rate.
   * Returns rows that disagree.
   */
  async costMismatches(tolerance: number = RULES.costTolerance) {
    const money = (v: string) => Number(v.replace(/[^0-9.-]/g, '') || 0);
    const bad: { row: Record<string, string>; expected: number }[] = [];
    for (const row of await this.rows()) {
      if (!row.Rate || /no rate/i.test(row.Rate) || /active/i.test(row.Status ?? '')) continue;
      const expected = Math.round(TimesheetsPage.hours(row.Duration) * money(row.Rate) * 100) / 100;
      if (Math.abs(expected - money(row.Cost)) > tolerance) bad.push({ row, expected });
    }
    return bad;
  }

  async headers() {
    return this.tableHeaders();
  }

  /** Table as objects keyed by header text. */
  async rows(limit: number = RULES.tableRowLimit): Promise<Record<string, string>[]> {
    const headers = await this.headers();
    const rows = this.tableRows;
    const n = Math.min(await rows.count(), limit);
    const out: Record<string, string>[] = [];
    for (let i = 0; i < n; i++) {
      const cells = (await rows.nth(i).locator('td').allInnerTexts()).map((t) => t.trim());
      const offset = cells.length - headers.length;
      out.push(Object.fromEntries(headers.map((h, j) => [h, cells[j + offset] ?? ''])));
    }
    return out;
  }
}
