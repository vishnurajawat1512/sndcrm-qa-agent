import type { Locator, Page } from 'playwright';
import { BaselineStore } from './baselineStore';
import { describeDef, type ElementDef } from './element';
import type { SmartLocator } from './smartLocator';

export type Severity = 'critical' | 'major' | 'minor' | 'info';

export interface IntegrityIssue {
  page: string;
  element: string;
  check: string;
  severity: Severity;
  expected?: string;
  actual?: string;
  detail?: string;
}

export interface TextSignature {
  title: string;
  headings: string[];
  labels: string[];
  buttons: string[];
  links: string[];
  placeholders: string[];
  images: { alt: string; src: string }[];
}

const asText = (v: string | RegExp) => (v instanceof RegExp ? v.toString() : v);
const matches = (actual: string, expected: string | RegExp) =>
  expected instanceof RegExp ? expected.test(actual) : actual.replace(/\s+/g, ' ').trim() === expected;

/**
 * Catches the regressions that functional steps usually miss:
 *  - an input that is visible but not editable / does not keep its value
 *  - a button that is disabled, covered by an overlay, or lost its label
 *  - logo image broken, swapped or visually changed
 *  - copy changes in headings, labels, buttons and placeholders
 */
export class UiIntegrity {
  constructor(
    private readonly page: Page,
    private readonly baselines = new BaselineStore(),
  ) {}

  async checkElements(pageName: string, defs: ElementDef[], locate: SmartLocator): Promise<IntegrityIssue[]> {
    const issues: IntegrityIssue[] = [];
    for (const def of defs) {
      const base = { page: pageName, element: def.key };
      let loc: Locator;
      try {
        loc = await locate.resolve(def, { timeout: 5_000 });
      } catch (e) {
        issues.push({ ...base, check: 'present', severity: 'critical', detail: `${describeDef(def)} missing` });
        continue;
      }
      issues.push(...(await this.checkOne(pageName, def, loc)));
    }
    return issues;
  }

  async checkOne(pageName: string, def: ElementDef, loc: Locator): Promise<IntegrityIssue[]> {
    const issues: IntegrityIssue[] = [];
    const base = { page: pageName, element: def.key };
    if (!(await loc.isVisible())) issues.push({ ...base, check: 'visible', severity: 'critical' });

    if (def.expectedText) {
      const actual = ((await loc.innerText().catch(() => '')) || (await loc.inputValue().catch(() => '')) || (await loc.getAttribute('aria-label')) || '').trim();
      if (!matches(actual, def.expectedText))
        issues.push({ ...base, check: 'text', severity: 'major', expected: asText(def.expectedText), actual });
    }

    switch (def.kind) {
      case 'input':
      case 'textarea': {
        if (!(await loc.isEnabled())) {
          if (!def.mayBeDisabled) issues.push({ ...base, check: 'enabled', severity: 'critical' });
        }
        else if (!(await loc.isEditable())) issues.push({ ...base, check: 'editable', severity: 'critical' });
        else if (def.probe !== false) {
          // fill-and-restore probe: proves the field accepts and keeps input
          const original = await loc.inputValue().catch(() => '');
          // Escape / outside clicks would close a dialog or drawer, so skip popover dismissal there
          const inDialog = await loc.evaluate((el) => !!el.closest('[role=dialog]')).catch(() => false);
          const type = (await loc.getAttribute('type')) ?? 'text';
          const probe = type === 'email' ? 'probe@qa.test' : type === 'number' || type === 'tel' ? '5551234' : 'QA probe';
          await loc.fill(probe);
          const kept = await loc.inputValue();
          await loc.fill(original);
          // typing may open a search/autocomplete popover that would cover the next element
          if (!inDialog) await loc.press('Escape').catch(() => undefined);
          await loc.blur().catch(() => undefined);
          const popover = this.page.locator('[data-radix-popper-content-wrapper]');
          await this.page.waitForTimeout(700); // debounced search popovers open late
          if (!inDialog && (await popover.first().isVisible().catch(() => false))) {
            // some filter popovers ignore Escape/blur – click empty space to dismiss
            const vp = this.page.viewportSize() ?? { width: 1440, height: 900 };
            await this.page.mouse.click(vp.width - 4, vp.height - 4);
            if (await popover.first().isVisible().catch(() => false))
              issues.push({ ...base, check: 'popover-dismiss', severity: 'minor', detail: 'popover opened by typing stays open after Escape / blur / outside click' });
          }
          if (!kept.replace(/\D/g, '').includes(probe.replace(/\D/g, '')) && kept !== probe)
            issues.push({ ...base, check: 'accepts-input', severity: 'critical', expected: probe, actual: kept });
        }
        if (def.required) {
          const required = await loc.evaluate((el) => {
            const input = el as HTMLInputElement;
            if (input.required || el.getAttribute('aria-required') === 'true') return true;
            const lbl = (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.parentElement?.querySelector('label') || el.closest('div')?.parentElement?.querySelector('label');
            return /\*/.test(lbl?.textContent ?? '');
          });
          if (!required) issues.push({ ...base, check: 'required-marker', severity: 'minor', detail: 'field should be marked mandatory' });
        }
        break;
      }
      case 'button':
      case 'tab':
      case 'link':
      case 'combobox':
      case 'switch':
      case 'checkbox': {
        if (!def.mayBeDisabled && !(await loc.isEnabled())) issues.push({ ...base, check: 'enabled', severity: 'critical' });
        const name = ((await loc.innerText().catch(() => '')) || (await loc.getAttribute('aria-label')) || (await loc.getAttribute('title')) || '').trim();
        const placeholder = await loc.getAttribute('placeholder');
        if (!name && placeholder)
          issues.push({ ...base, check: 'accessible-name', severity: 'minor', detail: `labelled only by placeholder "${placeholder}"` });
        else if (!name && def.kind !== 'switch' && def.kind !== 'checkbox')
          issues.push({ ...base, check: 'accessible-name', severity: 'major', detail: 'interactive element has no visible text or aria-label' });
        if (!def.mayBeDisabled) {
          // trial click = actionability check (not covered, stable, receives events) without side-effects
          const ok = await loc.click({ trial: true, timeout: 3_000 }).then(() => true, () => false);
          if (!ok) issues.push({ ...base, check: 'clickable', severity: 'critical', detail: 'element is covered or not actionable' });
        }
        if (def.kind === 'link') {
          const href = await loc.getAttribute('href');
          if (href !== null && (!href || href === '#')) issues.push({ ...base, check: 'href', severity: 'major', actual: href });
        }
        break;
      }
      case 'image':
      case 'logo': {
        const img = await loc.evaluate((el) => {
          if (el instanceof HTMLImageElement) return { loaded: el.complete && el.naturalWidth > 0, src: el.currentSrc || el.src, alt: el.alt };
          return { loaded: true, src: '', alt: el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '' };
        });
        if (!img.loaded) issues.push({ ...base, check: 'image-loaded', severity: 'critical', actual: img.src });
        const metaKey = `${def.key}.meta`;
        const meta = this.baselines.readJson<{ src: string; alt: string }>(pageName, metaKey);
        if (!meta) this.baselines.writeJson(pageName, metaKey, { src: img.src, alt: img.alt });
        else {
          if (meta.src && meta.src !== img.src) issues.push({ ...base, check: 'logo-src', severity: 'major', expected: meta.src, actual: img.src });
          if (meta.alt !== img.alt) issues.push({ ...base, check: 'logo-text', severity: 'major', expected: meta.alt, actual: img.alt });
        }
        const shot = await loc.screenshot({ animations: 'disabled' });
        const cmp = this.baselines.compareImage(pageName, def.key, shot);
        if (cmp.sizeChanged) issues.push({ ...base, check: 'logo-visual', severity: 'major', detail: `logo size changed – actual saved to ${cmp.diffPath}` });
        else if (cmp.diffRatio > 0.02)
          issues.push({ ...base, check: 'logo-visual', severity: 'major', detail: `${(cmp.diffRatio * 100).toFixed(1)}% pixels differ – diff: ${cmp.diffPath}` });
        break;
      }
    }
    return issues;
  }

  async captureTextSignature(rootSelector = 'body'): Promise<TextSignature> {
    return this.page.evaluate((rootSel) => {
      // "main main, body" = first selector that exists (querySelector would return document-order first)
      const root = rootSel.split(',').map((s) => document.querySelector(s.trim())).find(Boolean) ?? document.body;
      const vis = (e: Element) => (e as HTMLElement).offsetParent !== null || e.getClientRects().length > 0;
      // data rows, calendars and live counters are content, not UI copy
      const dynamic = (e: Element) =>
        !!e.closest('tbody, [role=row], [role=gridcell], [role=grid], [data-radix-popper-content-wrapper], .gm-style, [aria-roledescription=map]') ||
        /maps\.(googleapis|gstatic)\.com/.test((e as HTMLImageElement).src ?? '');
      const txt = (sel: string) =>
        [
          ...new Set(
            Array.from(root.querySelectorAll(sel))
              .filter((e) => vis(e) && !dynamic(e))
              .map((e) => ((e as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim().replace(/\s+\d+$/, ''))
              .filter((t) => t && t.length < 80 && !/\d/.test(t)),
          ),
        ].sort();
      return {
        title: document.title,
        headings: txt('h1,h2,h3,h4'),
        labels: txt('label,th'),
        buttons: txt('button,[role=button],[role=tab]'),
        links: txt('nav a, aside a'),
        placeholders: [...new Set(Array.from(root.querySelectorAll('[placeholder]')).filter(vis).map((e) => e.getAttribute('placeholder')!))].sort(),
        images: Array.from(root.querySelectorAll('img')).filter((i) => vis(i) && !dynamic(i)).map((i) => ({ alt: i.alt, src: i.src.split('?')[0] })),
      };
    }, rootSelector);
  }

  /** Compares visible copy against the baseline. Numbers are excluded (counts change every run). */
  async checkTextSignature(pageName: string, rootSelector = 'body'): Promise<IntegrityIssue[]> {
    const current = await this.captureTextSignature(rootSelector);
    const baseline = this.baselines.readJson<TextSignature>(pageName, 'text-signature');
    if (!baseline) {
      this.baselines.writeJson(pageName, 'text-signature', current);
      return [];
    }
    const issues: IntegrityIssue[] = [];
    if (baseline.title !== current.title)
      issues.push({ page: pageName, element: 'document.title', check: 'text', severity: 'major', expected: baseline.title, actual: current.title });
    for (const k of ['headings', 'labels', 'buttons', 'links', 'placeholders'] as const) {
      const removed = baseline[k].filter((t) => !current[k].includes(t));
      const added = current[k].filter((t) => !baseline[k].includes(t));
      for (const r of removed) {
        const similar = added.find((a) => a.toLowerCase().replace(/\W/g, '') === r.toLowerCase().replace(/\W/g, ''));
        issues.push({ page: pageName, element: k, check: 'text-changed', severity: k === 'headings' || k === 'buttons' ? 'major' : 'minor', expected: r, actual: similar ?? '(removed)' });
      }
      for (const a of added) issues.push({ page: pageName, element: k, check: 'text-added', severity: 'info', actual: a });
    }
    const baseImgs = new Set(baseline.images.map((i) => `${i.alt}|${i.src}`));
    for (const i of current.images) if (!baseImgs.has(`${i.alt}|${i.src}`)) issues.push({ page: pageName, element: 'images', check: 'image-changed', severity: 'major', actual: `${i.alt} ${i.src}` });
    return issues;
  }

  static format(issues: IntegrityIssue[]) {
    return issues.map((i) => `[${i.severity.toUpperCase()}] ${i.page}.${i.element} ${i.check}${i.expected !== undefined ? ` expected="${i.expected}"` : ''}${i.actual !== undefined ? ` actual="${i.actual}"` : ''}${i.detail ? ` – ${i.detail}` : ''}`).join('\n');
  }
}
