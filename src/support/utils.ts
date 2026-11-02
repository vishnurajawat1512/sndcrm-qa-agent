import { faker } from '@faker-js/faker';

export const RUN_TAG = 'QA-AUTO';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "QA-AUTO Service Area 1030-1412-37" – unique, searchable, easy to clean up. */
export function uniqueName(prefix: string) {
  const d = new Date();
  const stamp = `${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}-${faker.string.numeric(3)}`;
  return `${RUN_TAG} ${prefix} ${stamp}`;
}

/** Random 10-digit Los Angeles-area mobile number. */
export function randomUsPhone() {
  const area = faker.helpers.arrayElement(['213', '310', '323', '424', '626', '818']);
  return `${area}${faker.string.numeric({ length: 1, exclude: ['0', '1'] })}${faker.string.numeric(6)}`;
}

/** Keeps generating until `isFree` confirms the number is not used by an existing client. */
export async function uniquePhone(isFree?: (p: string) => Promise<boolean>, attempts = 5) {
  for (let i = 0; i < attempts; i++) {
    const p = randomUsPhone();
    if (!isFree || (await isFree(p))) return p;
  }
  throw new Error('Could not find an unused phone number');
}

export const digits = (s: string) => s.replace(/\D/g, '');

export const formatUsPhone = (p: string) => {
  const d = digits(p).slice(-10);
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
};

/** "Oct 30, 2026" – matches the app's date inputs. */
export const uiDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });

/** "4:00 PM" – matches the app's time comboboxes (15-minute steps). */
export const uiTime = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export function parseUiTime(t: string): number {
  const m = t.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) throw new Error(`Unparseable time "${t}"`);
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === 'PM') h += 12;
  return h * 60 + Number(m[2]);
}

/** Minutes between two UI times on possibly different dates. */
export function windowMinutes(startDate: string, startTime: string, endDate: string, endTime: string) {
  // Calendar days, not elapsed time – a DST change makes a local day 23 or 25 hours long.
  const day = (s: string) => {
    const d = new Date(s);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 60_000;
  };
  return day(endDate) - day(startDate) + parseUiTime(endTime) - parseUiTime(startTime);
}

/** Tomorrow at the given hour, rounded to the hour – keeps scheduled jobs in the future. */
export function futureSlot(daysAhead = 1, hour = 10) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, 0, 0, 0);
  return d;
}

export const addHours = (d: Date, h: number) => new Date(d.getTime() + h * 3_600_000);

export const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

export async function retry<T>(fn: () => Promise<T>, { attempts = 3, delayMs = 1_000 } = {}): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await sleep(delayMs * (i + 1));
    }
  }
  throw last;
}

/** Money string "$1,234.50" → 1234.5 */
export const money = (s: string) => Number(s.replace(/[^0-9.-]/g, '') || 0);

export const round2 = (n: number) => Math.round(n * 100) / 100;
