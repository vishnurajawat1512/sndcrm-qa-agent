import fs from 'fs';
import path from 'path';
import type { Locator, Page } from 'playwright';
import { captureFingerprint } from '../core/domScripts';

/**
 * Verifies a page against a plain-text requirement checklist (requirements/<name>.req.md):
 *
 *   # Requirement: Add New Client form
 *   route: /clients/new-clients
 *   ## Must have
 *   - heading "Add New Client"
 *   - input "Phone Number" required
 *   - button "Save Client" enabled
 *   ## Must not have
 *   - text "Something went wrong"
 *
 * Each found element is reported with its XPath and CSS so the agent can update page objects.
 */
export type ReqKind = 'heading' | 'input' | 'button' | 'link' | 'text' | 'image' | 'logo' | 'combobox' | 'switch' | 'tab' | 'column';

export interface ReqItem {
  raw: string;
  kind: ReqKind;
  text: string;
  flags: string[];
  negate: boolean;
}

export interface Requirement {
  name: string;
  title: string;
  route?: string;
  items: ReqItem[];
}

export interface ReqResult {
  item: ReqItem;
  ok: boolean;
  reason?: string;
  xpath?: string;
  css?: string;
}

export interface ReqReport {
  requirement: string;
  url: string;
  passed: number;
  failed: ReqResult[];
  results: ReqResult[];
}

export const REQUIREMENTS_DIR = 'requirements';

export function parseRequirement(src: string, name = 'inline'): Requirement {
  const req: Requirement = { name, title: name, items: [] };
  let negate = false;
  for (const line of src.split('\n').map((l) => l.trim())) {
    if (!line) continue;
    if (line.startsWith('# ')) req.title = line.replace(/^#\s*(Requirement:)?\s*/i, '');
    else if (/^route:/i.test(line)) req.route = line.split(':').slice(1).join(':').trim();
    else if (/^##\s*must not/i.test(line)) negate = true;
    else if (/^##/.test(line)) negate = false;
    else {
      const m = line.match(/^[-*]\s*(\w+)\s+"([^"]+)"\s*(.*)$/);
      if (m) req.items.push({ raw: line.replace(/^[-*]\s*/, ''), kind: m[1].toLowerCase() as ReqKind, text: m[2], flags: m[3].split(/\s+/).filter(Boolean), negate });
    }
  }
  return req;
}

export function loadRequirement(name: string): Requirement {
  const file = fs.existsSync(name) ? name : path.join(REQUIREMENTS_DIR, name.endsWith('.md') ? name : `${name}.req.md`);
  return parseRequirement(fs.readFileSync(file, 'utf8'), path.basename(file).replace(/\.req\.md$/, ''));
}

export class RequirementVerifier {
  constructor(private readonly page: Page) {}

  private candidates(item: ReqItem): Locator[] {
    const p = this.page;
    const name = item.text;
    const rx = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    switch (item.kind) {
      case 'heading':
        return [p.getByRole('heading', { name, exact: true }), p.getByRole('heading', { name: rx })];
      case 'input': {
        const field = p.locator('input:not([type=hidden]), textarea, select, [contenteditable=true]');
        return [p.getByLabel(rx).and(field), p.getByPlaceholder(rx), p.locator(`xpath=//label[contains(normalize-space(),"${name}")]/following::*[self::input or self::textarea][1]`)];
      }
      case 'button':
        return [p.getByRole('button', { name, exact: true }), p.getByRole('button', { name: rx })];
      case 'link':
        return [p.getByRole('link', { name, exact: true }), p.getByRole('link', { name: rx })];
      case 'tab':
        return [p.getByRole('tab', { name: rx }), p.getByRole('button', { name: rx })];
      case 'combobox':
        return [p.getByRole('combobox', { name: rx }), p.getByPlaceholder(rx), p.locator(`xpath=//label[contains(normalize-space(),"${name}")]/following::*[@role='combobox'][1]`)];
      case 'switch':
        return [p.getByRole('switch', { name: rx }), p.locator(`xpath=//*[normalize-space()="${name}"]/following::*[@role='switch'][1]`)];
      case 'image':
      case 'logo':
        return [p.getByRole('img', { name: rx }), p.locator(`img[alt*="${name}" i]`), p.getByRole('heading', { name, exact: true })];
      case 'column':
        return [p.getByRole('columnheader', { name: rx }), p.locator('th').filter({ hasText: rx })];
      default:
        return [p.getByText(name, { exact: true }), p.getByText(rx)];
    }
  }

  private async find(item: ReqItem): Promise<Locator | undefined> {
    for (const c of this.candidates(item)) {
      const loc = c.filter({ visible: true }).first();
      if ((await loc.count().catch(() => 0)) > 0) return loc;
    }
    return undefined;
  }

  async verifyItem(item: ReqItem): Promise<ReqResult> {
    const loc = await this.find(item);
    if (item.negate) return loc ? { item, ok: false, reason: 'present but must not be' } : { item, ok: true };
    if (!loc) return { item, ok: false, reason: 'not found' };
    const fp = await loc.evaluate(captureFingerprint).catch(() => undefined);
    const res: ReqResult = { item, ok: true, xpath: fp?.xpath, css: fp?.css };
    for (const flag of item.flags) {
      if (flag === 'enabled' && !(await loc.isEnabled())) return { ...res, ok: false, reason: 'disabled' };
      if (flag === 'disabled' && (await loc.isEnabled())) return { ...res, ok: false, reason: 'should be disabled' };
      if (flag === 'editable' && !(await loc.isEditable())) return { ...res, ok: false, reason: 'not editable' };
      if (flag === 'required') {
        const marked = await loc.evaluate((el) => {
          if ((el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true') return true;
          const lbl = (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.parentElement?.querySelector('label') || el.closest('div')?.parentElement?.querySelector('label');
          return /\*/.test(lbl?.textContent ?? '');
        });
        if (!marked) return { ...res, ok: false, reason: 'not marked as required (*)' };
      }
      if (flag === 'checked' && (await loc.getAttribute('aria-checked')) !== 'true') return { ...res, ok: false, reason: 'not checked' };
    }
    return res;
  }

  async verify(req: Requirement): Promise<ReqReport> {
    const results: ReqResult[] = [];
    for (const item of req.items) results.push(await this.verifyItem(item));
    return { requirement: req.name, url: this.page.url(), passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok), results };
  }

  verifyFile(name: string) {
    return this.verify(loadRequirement(name));
  }

  static format(r: ReqReport) {
    return [
      `Requirement "${r.requirement}" on ${r.url}: ${r.passed}/${r.results.length} passed`,
      ...r.results.map((x) => `${x.ok ? '✔' : '✘'} ${x.item.negate ? 'NOT ' : ''}${x.item.raw}${x.reason ? ` – ${x.reason}` : ''}${x.xpath ? `  [${x.xpath}]` : ''}`),
    ].join('\n');
  }
}
