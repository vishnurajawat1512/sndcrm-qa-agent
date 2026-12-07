import { expect, type Page, type Request } from '@playwright/test';
import { TIMEOUT } from '../../support/constants';

export type SortState = 'asc' | 'desc' | 'none';

/**
 * Shared data-table helper (SCRUM-237/238/239/440). Two header styles exist:
 *  - "menu": the header button opens an Asc / Desc menu on pointer-down (franchisee app);
 *  - "toggle": a click cycles the sort (Super Admin).
 * Every sort request is captured so tests can check the sorting is done by the server.
 */
export class Grid {
  readonly sortRequests: { op: string; sort: string }[] = [];
  private listening = false;

  constructor(private readonly page: Page, private readonly root = page.locator('main').last()) {}

  listen() {
    if (this.listening) return;
    this.listening = true;
    this.page.on('request', (r: Request) => {
      if (!/graphql/.test(r.url()) || r.method() !== 'POST') return;
      const body = r.postData() ?? '';
      try {
        const j = JSON.parse(body);
        const vars = JSON.stringify(j.variables ?? {});
        const m = vars.match(/"sort(?:By|Order|Direction)?":\s*(\[[^\]]*\]|\{[^}]*\}|"[^"]*")/g);
        if (m) this.sortRequests.push({ op: j.operationName ?? '', sort: m.join(' ') });
      } catch {
        /* not JSON */
      }
    });
  }

  header(name: string) {
    return this.root.locator('table thead th').filter({ has: this.page.getByRole('button', { name, exact: true }) }).first();
  }

  async headerState(name: string): Promise<{ state: SortState; icons: string; ariaSort: string | null }> {
    const th = this.header(name);
    const info = await th.evaluate((e) => ({ aria: e.getAttribute('aria-sort'), html: e.innerHTML }));
    const icons = (info.html.match(/lucide-[a-z0-9-]+/g) ?? []).filter((c) => c !== 'lucide').join(',');
    const state: SortState =
      info.aria === 'ascending' || /arrow-up(?!-down)|chevron-up|sort-asc|arrow-up-narrow|arrow-up-a-z|arrow-up-0-1/.test(icons) ? 'asc' : info.aria === 'descending' || /arrow-down(?!-up)|chevron-down|sort-desc|arrow-down-wide|arrow-down-z-a|arrow-down-1-0/.test(icons) ? 'desc' : 'none';
    return { state, icons, ariaSort: info.aria };
  }

  /** "menu" or "toggle", found by pressing the header once and looking for an Asc/Desc menu. */
  async style(name: string): Promise<'menu' | 'toggle'> {
    const button = this.header(name).getByRole('button', { name, exact: true });
    await button.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse' });
    const menu = this.page.getByRole('menuitem', { name: 'Asc', exact: true });
    if (await menu.isVisible({ timeout: 1500 }).catch(() => false)) {
      await this.page.keyboard.press('Escape');
      return 'menu';
    }
    return 'toggle';
  }

  async menuItems(name: string) {
    const button = this.header(name).getByRole('button', { name, exact: true });
    await button.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse' });
    await expect(this.page.getByRole('menuitem').first()).toBeVisible({ timeout: TIMEOUT.visible });
    const items = (await this.page.getByRole('menuitem').allInnerTexts()).map((t) => t.trim());
    await this.page.keyboard.press('Escape');
    return items;
  }

  async chooseFromMenu(name: string, item: string) {
    const button = this.header(name).getByRole('button', { name, exact: true });
    await button.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse' });
    const mi = this.page.getByRole('menuitem', { name: item, exact: true });
    await mi.click({ timeout: 5000 }).catch(() => mi.click({ force: true }));
    await this.settle();
  }

  async click(name: string) {
    await this.header(name).getByRole('button', { name, exact: true }).click();
    await this.settle();
  }

  async settle() {
    await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => undefined);
    await this.page.waitForTimeout(900);
  }

  async headers() {
    return (await this.root.locator('table thead th').allInnerTexts()).map((h) => h.trim());
  }

  async column(name: string) {
    const headers = await this.headers();
    const i = headers.indexOf(name);
    if (i < 0) throw new Error(`No "${name}" column: ${headers.join(', ')}`);
    // First line only: cells can carry hover buttons ("Quick view") or notes under the value.
    return (await this.root.locator(`table tbody tr td:nth-child(${i + 1})`).allInnerTexts()).map((t) => t.trim().split('\n')[0].trim()).filter((t) => t && !/^No results/i.test(t));
  }

  async nextPage() {
    await this.root.getByRole('button', { name: 'Go to next page' }).click();
    await this.settle();
  }

  async lastPage() {
    await this.root.getByRole('button', { name: 'Go to last page' }).click();
    await this.settle();
  }
}

/** Compare cell texts as numbers, money, dates or text. */
export function compareCells(a: string, b: string) {
  const num = (v: string) => (/^[#$-]?[\d,]+(\.\d+)?$/.test(v.replace(/\s/g, '')) ? Number(v.replace(/[^\d.-]/g, '')) : undefined);
  const x = num(a), y = num(b);
  if (x !== undefined && y !== undefined) return x - y;
  const da = Date.parse(a), db = Date.parse(b);
  if (/\d{4}|\d{1,2}\/\d{1,2}/.test(a) && !Number.isNaN(da) && !Number.isNaN(db)) return da - db;
  return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
}

export const isSorted = (values: string[], dir: 'asc' | 'desc') =>
  values.every((v, i) => i === 0 || (dir === 'asc' ? compareCells(values[i - 1], v) <= 0 : compareCells(values[i - 1], v) >= 0));
