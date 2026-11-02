import type { Locator, Page } from 'playwright';
import { ENV } from '../../config/env';
import { captureFingerprint, rankCandidates, type Fingerprint } from './domScripts';
import { describeDef, type ElementDef, type ElementKind } from './element';
import { MemoryGraph } from './memoryGraph';

export interface HealEvent {
  page: string;
  element: string;
  description: string;
  brokenStrategies: string[];
  healedWith: { xpath: string; css: string };
  score: number;
  at: string;
}

interface Candidate {
  strategy: string;
  locator: Locator;
}

/** CSS used to collect healing candidates for each element kind. */
const KIND_SELECTOR: Record<ElementKind, string> = {
  input: 'input:not([type=hidden]),[contenteditable=true]',
  textarea: 'textarea,[contenteditable=true]',
  button: 'button,[role=button],a,input[type=submit]',
  link: 'a,[role=link],button',
  text: 'p,span,div,label,td,li,h1,h2,h3,h4',
  heading: 'h1,h2,h3,h4,[role=heading]',
  image: 'img,svg,[role=img]',
  logo: 'img,svg,[role=img],h1,a',
  combobox: '[role=combobox],select,input,button',
  checkbox: '[role=checkbox],input[type=checkbox]',
  switch: '[role=switch],input[type=checkbox]',
  tab: '[role=tab],button',
  table: 'table,[role=table],[role=grid]',
  container: 'div,section,form,[role=dialog],main',
};

/**
 * Resolves ElementDefs to Playwright locators with layered fallbacks:
 *   1. the strategy that worked last time (from the memory graph)
 *   2. the declared strategies (testId → role → label → placeholder → css → xpath → text)
 *   3. a previously healed selector
 *   4. fingerprint similarity search over the live DOM (auto-heal)
 * Every outcome is written to the memory graph so the agent can learn which locators are brittle.
 */
export class SmartLocator {
  static heals: HealEvent[] = [];

  constructor(
    private readonly page: Page,
    private readonly pageName: string,
    private readonly memory = MemoryGraph.instance(),
    private readonly onHeal?: (e: HealEvent) => void,
  ) {}

  private nodeId(def: ElementDef) {
    return `element:${this.pageName}.${def.key}`;
  }

  private candidates(def: ElementDef, scope: Page | Locator): Candidate[] {
    const c: Candidate[] = [];
    if (def.testId) c.push({ strategy: 'testId', locator: scope.getByTestId(def.testId) });
    if (def.role) c.push({ strategy: 'role', locator: scope.getByRole(def.role.role, { name: def.role.name, exact: def.role.exact }) });
    if (def.label) c.push({ strategy: 'label', locator: scope.getByLabel(def.label) });
    if (def.placeholder) c.push({ strategy: 'placeholder', locator: scope.getByPlaceholder(def.placeholder) });
    if (def.css) c.push({ strategy: 'css', locator: scope.locator(def.css) });
    if (def.xpath) c.push({ strategy: 'xpath', locator: scope.locator(`xpath=${def.xpath}`) });
    if (def.text) c.push({ strategy: 'text', locator: scope.getByText(def.text, { exact: typeof def.text === 'string' }) });

    const node = this.memory.getNode(this.nodeId(def));
    if (node?.props.lastHealedTo) c.push({ strategy: 'healed', locator: scope.locator(`xpath=${node.props.lastHealedTo.xpath}`) });

    const preferred = node?.props.preferredStrategy;
    if (preferred) c.sort((a, b) => (a.strategy === preferred ? -1 : b.strategy === preferred ? 1 : 0));
    return c;
  }

  /** Returns the first visible match; waits up to `timeout`, then tries to heal. */
  async resolve(def: ElementDef, opts: { timeout?: number; scope?: Locator; allowHidden?: boolean; heal?: boolean } = {}): Promise<Locator> {
    const timeout = opts.timeout ?? ENV.actionTimeout;
    const scope = opts.scope ?? this.page;
    const cands = this.candidates(def, scope);
    const id = this.nodeId(def);
    this.memory.upsertNode(`page:${this.pageName}`, 'page', {}, this.pageName);
    this.memory.upsertNode(id, 'element', { kind: def.kind, description: describeDef(def) }, `${this.pageName}.${def.key}`);
    this.memory.addEdge(`page:${this.pageName}`, id, 'HAS_ELEMENT');

    const deadline = Date.now() + timeout;
    while (true) {
      for (const cand of cands) {
        const loc = opts.allowHidden ? cand.locator.first() : cand.locator.filter({ visible: true }).first();
        if ((await loc.count().catch(() => 0)) > 0) {
          this.memory.bump(id, 'element', 'resolved');
          const node = this.memory.getNode(id)!;
          node.props.preferredStrategy = cand.strategy;
          // learn a fingerprint for future healing (cheap, once per run per element)
          if (!node.props.fpAt || Date.now() - Date.parse(node.props.fpAt) > 3_600_000) {
            const fp = await loc.evaluate(captureFingerprint).catch(() => undefined);
            if (fp) this.memory.upsertNode(id, 'element', { fingerprint: fp, fpAt: new Date().toISOString() });
          }
          return loc;
        }
      }
      if (Date.now() >= deadline) break;
      await this.page.waitForTimeout(250);
    }

    if (opts.heal !== false && ENV.selfHeal) {
      const healed = await this.heal(def, cands.map((c) => c.strategy), opts.scope);
      if (healed) return healed;
    }
    this.memory.bump(id, 'element', 'failed');
    throw new Error(
      `[SmartLocator] ${this.pageName}.${def.key} (${describeDef(def)}) not found. Tried: ${cands.map((c) => c.strategy).join(', ')}` +
        (ENV.selfHeal ? ' and fingerprint healing.' : '.'),
    );
  }

  /** Builds a fingerprint from the definition when the element was never seen before. */
  private fingerprintFromDef(def: ElementDef): Partial<Fingerprint> {
    const str = (v?: string | RegExp) => (v instanceof RegExp ? v.source.replace(/[\\^$.*+?()[\]{}|]/g, ' ').trim() : v);
    const idFromCss = def.css?.match(/#([\w-]+)/)?.[1];
    const nameFromCss = def.css?.match(/\[name=["']?([^"'\]]+)/)?.[1];
    return {
      testId: def.testId,
      id: idFromCss,
      name: nameFromCss,
      placeholder: str(def.placeholder),
      label: str(def.label),
      aria: def.role?.name ? str(def.role.name) : undefined,
      text: str(def.text ?? (def.kind === 'button' || def.kind === 'link' || def.kind === 'heading' ? def.role?.name : undefined)),
    };
  }

  async heal(def: ElementDef, broken: string[], scope?: Locator): Promise<Locator | undefined> {
    const id = this.nodeId(def);
    const stored = this.memory.getNode(id)?.props.fingerprint as Fingerprint | undefined;
    const fp = { ...this.fingerprintFromDef(def), ...(stored ?? {}) };
    delete (fp as any).xpath;
    delete (fp as any).css;
    const ranked = await this.page
      .evaluate(rankCandidates, { fp, selector: KIND_SELECTOR[def.kind], captureSrc: captureFingerprint.toString(), limit: 3 })
      .catch(() => []);
    const best = ranked[0];
    if (!best || best.score < ENV.healThreshold) {
      this.memory.addEdge(id, `failure:${id}`, 'FAILED_AT', { bestScore: best?.score ?? 0, at: new Date().toISOString() });
      return undefined;
    }
    const loc = (scope ?? this.page).locator(`xpath=${best.fp.xpath}`).first();
    const event: HealEvent = {
      page: this.pageName,
      element: def.key,
      description: describeDef(def),
      brokenStrategies: broken,
      healedWith: { xpath: best.fp.xpath, css: best.fp.css },
      score: Number(best.score.toFixed(3)),
      at: new Date().toISOString(),
    };
    SmartLocator.heals.push(event);
    this.memory.bump(id, 'element', 'healed');
    this.memory.upsertNode(id, 'element', { lastHealedTo: event.healedWith, preferredStrategy: 'healed', fingerprint: best.fp });
    this.memory.upsertNode(`locator:${best.fp.xpath}`, 'locator', { xpath: best.fp.xpath, css: best.fp.css });
    this.memory.addEdge(id, `locator:${best.fp.xpath}`, 'HEALED_TO', { score: event.score });
    this.onHeal?.(event);
    return loc;
  }
}
