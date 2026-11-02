import type { Page } from 'playwright';

export type AriaRole = Parameters<Page['getByRole']>[0];

export type ElementKind =
  | 'input'
  | 'textarea'
  | 'button'
  | 'link'
  | 'text'
  | 'heading'
  | 'image'
  | 'logo'
  | 'combobox'
  | 'checkbox'
  | 'switch'
  | 'tab'
  | 'table'
  | 'container';

/**
 * A page element described by several independent strategies. The SmartLocator tries them in
 * order of reliability and falls back to fingerprint-based healing when all of them break.
 */
export interface ElementDef {
  /** Filled in by `elements()` – the property name in the page object. */
  key: string;
  kind: ElementKind;
  description?: string;
  testId?: string;
  role?: { role: AriaRole; name?: string | RegExp; exact?: boolean };
  label?: string | RegExp;
  placeholder?: string | RegExp;
  css?: string;
  xpath?: string;
  text?: string | RegExp;
  /** Text the element must show; checked by the UI integrity engine to catch copy changes. */
  expectedText?: string | RegExp;
  /** Marked as required ("*") on the form. */
  required?: boolean;
  /** Element may legitimately be disabled (skip "enabled" assertion). */
  mayBeDisabled?: boolean;
  /** Include in the default UI-integrity sweep for its page (default true for inputs/buttons/logos). */
  integrity?: boolean;
  /** Fill-and-restore probe for inputs during integrity checks (default true). */
  probe?: boolean;
  /** Scope: resolve inside another element of the same page. */
  within?: string;
}

export type ElementSpec = Omit<ElementDef, 'key'>;

/** Assigns keys to element specs so `this.el.loginButton.key === 'loginButton'`. */
export function elements<T extends Record<string, ElementSpec>>(specs: T): { [K in keyof T]: ElementDef } {
  const out = {} as { [K in keyof T]: ElementDef };
  for (const k of Object.keys(specs) as (keyof T)[]) out[k] = { ...specs[k], key: String(k) };
  return out;
}

export const describeDef = (d: ElementDef) =>
  d.description ??
  `${d.kind} ${String(d.role?.name ?? d.label ?? d.placeholder ?? d.text ?? d.testId ?? d.css ?? d.xpath ?? d.key)}`;

export const serializable = (d: ElementDef) =>
  JSON.parse(JSON.stringify(d, (_k, v) => (v instanceof RegExp ? `/${v.source}/${v.flags}` : v)));
