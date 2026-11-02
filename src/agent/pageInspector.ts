import type { Page } from 'playwright';
import { captureFingerprint, harvestElements, type Fingerprint } from '../core/domScripts';
import type { ElementDef } from '../core/element';
import { MemoryGraph } from '../core/memoryGraph';
import { SmartLocator } from '../core/smartLocator';
import type { BasePage } from '../pages/BasePage';

export type InspectedElement = Fingerprint & { kind: string; suggestedKey: string };

const camel = (s: string) =>
  s
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()))
    .join('');

const KIND_SUFFIX: Record<string, string> = { input: 'Input', textarea: 'Input', button: 'Button', link: 'Link', combobox: 'Select', switch: 'Switch', checkbox: 'Checkbox', tab: 'Tab', image: 'Image', heading: 'Heading', text: 'Text' };

/**
 * The agent's eyes: harvests the live DOM into element descriptors with XPath/CSS,
 * generates POJO page-object code from them, and diffs a live page against a registered page object.
 */
export class PageInspector {
  constructor(
    private readonly page: Page,
    private readonly memory = MemoryGraph.instance(),
  ) {}

  async inspect(rootSelector?: string): Promise<InspectedElement[]> {
    const raw = await this.page.evaluate(harvestElements, { captureSrc: captureFingerprint.toString(), rootSelector });
    const seen = new Set<string>();
    return raw
      .filter((e) => !(e.kind === 'text' && !e.text))
      .map((e) => {
        const base = camel(e.label ?? e.aria ?? e.placeholder ?? e.text ?? e.name ?? e.id ?? e.alt ?? e.kind) || e.kind;
        let key = `${base}${KIND_SUFFIX[e.kind] ?? ''}`;
        for (let i = 2; seen.has(key); i++) key = `${base}${KIND_SUFFIX[e.kind] ?? ''}${i}`;
        seen.add(key);
        return { ...e, suggestedKey: key };
      });
  }

  /** Emits TypeScript for a page object matching the framework's conventions. */
  generatePageObject(className: string, route: string, items: InspectedElement[]): string {
    const lines = items
      .filter((e) => ['input', 'textarea', 'button', 'link', 'combobox', 'switch', 'checkbox', 'tab', 'image', 'heading'].includes(e.kind))
      .map((e) => {
        const kind = e.kind === 'image' ? 'image' : e.kind;
        const parts: string[] = [`kind: '${kind}'`];
        const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
        const roleFor: Record<string, string> = { button: 'button', link: 'link', heading: 'heading', tab: 'tab', switch: 'switch', checkbox: 'checkbox', image: 'img' };
        const accName = e.aria ?? e.text ?? e.alt;
        if (e.testId) parts.push(`testId: ${q(e.testId)}`);
        if (roleFor[e.kind] && accName) parts.push(`role: { role: '${roleFor[e.kind]}', name: ${q(accName)} }`);
        if (e.placeholder) parts.push(`placeholder: ${q(e.placeholder)}`);
        if (e.label && (e.kind === 'input' || e.kind === 'textarea' || e.kind === 'combobox')) parts.push(`label: ${q(e.label.replace(/\s*\*$/, ''))}`);
        parts.push(`css: ${q(e.css)}`);
        parts.push(`xpath: ${q(e.xpath)}`);
        if (['button', 'link', 'heading', 'tab'].includes(e.kind) && e.text) parts.push(`expectedText: ${q(e.text)}`);
        if (e.label?.includes('*')) parts.push('required: true');
        return `    ${e.suggestedKey}: { ${parts.join(', ')} },`;
      });
    const first = items.find((e) => e.kind === 'heading') ?? items[0];
    // Written to src/pages/<folder>/ – move `el` into <folder>.locators.ts to match the other pages.
    return `import { elements } from '../../core/element';
import { BasePage } from '../BasePage';

export class ${className} extends BasePage {
  readonly name = '${className.replace(/Page$/, '')}';
  readonly route = '${route}';

  readonly el = elements({
${lines.join('\n')}
  });

  protected readonly readyElement = this.el.${first?.suggestedKey ?? 'heading'};
}
`;
  }

  /**
   * Compares a registered page object against the live page:
   *  - broken: definition no longer resolves with its declared strategies (heal candidate given)
   *  - textChanged: element found but its expectedText differs
   *  - unmapped: interactive elements on the page that the page object does not know about
   */
  async diff(po: BasePage) {
    const smart = new SmartLocator(this.page, po.name, this.memory);
    const broken: { key: string; healedTo?: { xpath: string; css: string }; score?: number }[] = [];
    const textChanged: { key: string; expected: string; actual: string }[] = [];
    const mappedXpaths = new Set<string>();
    for (const def of Object.values(po.el) as ElementDef[]) {
      try {
        const loc = await smart.resolve(def, { timeout: 2_000, heal: false });
        const fp = await loc.evaluate(captureFingerprint);
        mappedXpaths.add(fp.xpath);
        if (def.expectedText) {
          const actual = (fp.text ?? fp.aria ?? '').trim();
          const ok = def.expectedText instanceof RegExp ? def.expectedText.test(actual) : actual === def.expectedText;
          if (!ok) textChanged.push({ key: def.key, expected: String(def.expectedText), actual });
        }
      } catch {
        const before = SmartLocator.heals.length;
        const healed = await smart.heal(def, ['declared']);
        const ev = SmartLocator.heals[before];
        broken.push({ key: def.key, healedTo: healed ? ev?.healedWith : undefined, score: ev?.score });
      }
    }
    const live = await this.inspect('main main');
    const unmapped = live.filter((e) => ['input', 'textarea', 'button', 'combobox', 'link'].includes(e.kind) && !mappedXpaths.has(e.xpath)).map((e) => ({ suggestedKey: e.suggestedKey, kind: e.kind, xpath: e.xpath, css: e.css, text: e.text ?? e.placeholder ?? e.label }));
    this.memory.upsertNode(`page:${po.name}`, 'page', { lastDiffAt: new Date().toISOString(), broken: broken.length, textChanged: textChanged.length, unmapped: unmapped.length });
    this.memory.flush();
    return { page: po.name, url: this.page.url(), broken, textChanged, unmapped };
  }
}
