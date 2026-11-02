/**
 * Functions executed inside the browser via page.evaluate / locator.evaluate.
 * They must be fully self-contained (no closures over Node-side variables).
 */

export interface Fingerprint {
  tag: string;
  id?: string;
  name?: string;
  type?: string;
  role?: string;
  testId?: string;
  placeholder?: string;
  aria?: string;
  label?: string;
  text?: string;
  href?: string;
  src?: string;
  alt?: string;
  classes?: string[];
  xpath: string;
  css: string;
  rect?: { x: number; y: number; w: number; h: number };
}

/** Capture a fingerprint of a resolved element (used later for healing). */
export function captureFingerprint(el: Element): Fingerprint {
  const attr = (n: string) => el.getAttribute(n) || undefined;
  const isDynamicId = (v?: string | null) => !v || /^radix-|^:r|^_r_|\d{4,}|[0-9a-f]{8}-/.test(v);
  const clean = (s?: string | null) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 120) || undefined;

  const labelFor = () => {
    const id = el.id;
    let l: Element | null = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
    if (!l) l = el.closest('label');
    if (!l) {
      // shadcn pattern: <div><label/> <input/></div>
      const parent = el.parentElement;
      l = parent?.querySelector(':scope > label') ?? parent?.parentElement?.querySelector(':scope > label') ?? null;
    }
    return clean(l?.textContent);
  };

  const xpathOf = (node: Element): string => {
    const tag = node.tagName.toLowerCase();
    const id = node.getAttribute('id');
    if (id && !isDynamicId(id) && document.querySelectorAll(`#${CSS.escape(id)}`).length === 1) return `//*[@id='${id}']`;
    for (const a of ['data-testid', 'name', 'aria-label', 'placeholder']) {
      const v = node.getAttribute(a);
      if (v && !v.includes("'")) {
        const xp = `//${tag}[@${a}='${v}']`;
        if (document.evaluate(`count(${xp})`, document, null, XPathResult.NUMBER_TYPE, null).numberValue === 1) return xp;
      }
    }
    const txt = (node.textContent || '').trim();
    if (['button', 'a', 'h1', 'h2', 'h3', 'label'].includes(tag) && txt && txt.length < 40 && !txt.includes("'")) {
      const xp = `//${tag}[normalize-space()='${txt.replace(/\s+/g, ' ')}']`;
      if (document.evaluate(`count(${xp})`, document, null, XPathResult.NUMBER_TYPE, null).numberValue === 1) return xp;
    }
    const parts: string[] = [];
    let cur: Element | null = node;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      const t = cur.tagName.toLowerCase();
      const cid = cur.getAttribute('id');
      if (cid && !isDynamicId(cid)) {
        parts.unshift(`*[@id='${cid}']`);
        return '//' + parts.join('/');
      }
      const sibs = cur.parentElement ? Array.from(cur.parentElement.children).filter((c) => c.tagName === cur!.tagName) : [];
      parts.unshift(sibs.length > 1 ? `${t}[${sibs.indexOf(cur) + 1}]` : t);
      cur = cur.parentElement;
    }
    return '/html/' + parts.join('/');
  };

  const cssOf = (node: Element): string => {
    const tag = node.tagName.toLowerCase();
    const id = node.getAttribute('id');
    if (id && !isDynamicId(id)) return `#${CSS.escape(id)}`;
    for (const a of ['data-testid', 'name', 'aria-label', 'placeholder']) {
      const v = node.getAttribute(a);
      if (v) {
        const sel = `${tag}[${a}="${v.replace(/"/g, '\\"')}"]`;
        if (document.querySelectorAll(sel).length === 1) return sel;
      }
    }
    const parts: string[] = [];
    let cur: Element | null = node;
    while (cur && cur.nodeType === 1 && parts.length < 6) {
      const t = cur.tagName.toLowerCase();
      const cid = cur.getAttribute('id');
      if (cid && !isDynamicId(cid)) {
        parts.unshift(`#${CSS.escape(cid)}`);
        break;
      }
      const sibs = cur.parentElement ? Array.from(cur.parentElement.children).filter((c) => c.tagName === cur!.tagName) : [];
      parts.unshift(sibs.length > 1 ? `${t}:nth-of-type(${sibs.indexOf(cur) + 1})` : t);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  };

  const r = el.getBoundingClientRect();
  const cls = typeof (el as HTMLElement).className === 'string' ? (el as HTMLElement).className : '';
  return {
    tag: el.tagName.toLowerCase(),
    id: isDynamicId(el.id) ? undefined : el.id,
    name: attr('name'),
    type: attr('type'),
    role: attr('role'),
    testId: attr('data-testid'),
    placeholder: attr('placeholder'),
    aria: attr('aria-label'),
    label: labelFor(),
    text: clean((el as HTMLElement).innerText ?? el.textContent),
    href: attr('href'),
    src: attr('src')?.slice(0, 200),
    alt: attr('alt'),
    classes: cls.split(/\s+/).filter((c) => c && !c.includes(':') && !c.includes('[')).slice(0, 12),
    xpath: xpathOf(el),
    css: cssOf(el),
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
  };
}

/**
 * Score every visible candidate in the document against a fingerprint and return the best ones.
 * Runs entirely in the browser; `captureFingerprint` is passed in as a string and re-hydrated.
 */
export function rankCandidates(args: { fp: Partial<Fingerprint>; selector: string; captureSrc: string; limit: number }) {
  // eslint-disable-next-line no-new-func
  const capture = new Function(`return (${args.captureSrc})`)() as (el: Element) => Fingerprint;
  const norm = (s?: string) => (s || '').toLowerCase().replace(/[*:\s]+/g, ' ').trim();
  const lev = (a: string, b: string) => {
    if (a === b) return 1;
    if (!a || !b) return 0;
    const m = a.length, n = b.length;
    const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++)
      for (let j = 1; j <= n; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return 1 - d[m][n] / Math.max(m, n);
  };
  const sim = (a?: string, b?: string) => {
    const x = norm(a), y = norm(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    if (x.includes(y) || y.includes(x)) return 0.85;
    return lev(x.slice(0, 60), y.slice(0, 60));
  };
  const jaccard = (a: string[] = [], b: string[] = []) => {
    if (!a.length || !b.length) return 0;
    const sa = new Set(a), sb = new Set(b);
    const inter = [...sa].filter((x) => sb.has(x)).length;
    return inter / new Set([...sa, ...sb]).size;
  };
  const weights: [keyof Fingerprint, number, (a: any, b: any) => number][] = [
    ['testId', 4, (a, b) => (a === b ? 1 : 0)],
    ['id', 3, (a, b) => (a === b ? 1 : sim(a, b) * 0.6)],
    ['name', 3, (a, b) => (a === b ? 1 : sim(a, b) * 0.6)],
    ['placeholder', 2.5, sim],
    ['aria', 2.5, sim],
    ['label', 2.5, sim],
    ['text', 3, sim],
    ['alt', 2, sim],
    ['href', 1.5, sim],
    ['src', 1.5, sim],
    ['tag', 1, (a, b) => (a === b ? 1 : 0)],
    ['type', 1, (a, b) => (a === b ? 1 : 0)],
    ['role', 1, (a, b) => (a === b ? 1 : 0)],
    ['classes', 1, jaccard],
  ];
  const visible = (e: Element) => {
    const r = e.getBoundingClientRect();
    const st = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  };
  const fp = args.fp;
  const results: { score: number; fp: Fingerprint }[] = [];
  for (const el of Array.from(document.querySelectorAll(args.selector))) {
    if (!visible(el)) continue;
    const c = capture(el);
    let total = 0, got = 0;
    for (const [k, w, f] of weights) {
      const want = (fp as any)[k];
      if (want === undefined || want === null || (Array.isArray(want) && !want.length)) continue;
      total += w;
      got += w * f((c as any)[k], want);
    }
    // small bonus for being near the previous position
    if (fp.rect && c.rect) {
      const dist = Math.hypot(fp.rect.x - c.rect.x, fp.rect.y - c.rect.y);
      total += 0.5;
      got += 0.5 * Math.max(0, 1 - dist / 800);
    }
    if (total > 0) results.push({ score: got / total, fp: c });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, args.limit);
}

/** Harvest every interactive / meaningful element on the page (agent inspection). */
export function harvestElements(args: { captureSrc: string; rootSelector?: string }) {
  // eslint-disable-next-line no-new-func
  const capture = new Function(`return (${args.captureSrc})`)() as (el: Element) => Fingerprint;
  const root = (args.rootSelector && document.querySelector(args.rootSelector)) || document.body;
  const sel = [
    'input:not([type=hidden])', 'textarea', 'select', 'button', 'a[href]', '[role=button]', '[role=combobox]',
    '[role=switch]', '[role=checkbox]', '[role=tab]', '[role=link]', 'img', 'h1', 'h2', 'h3', 'label', 'th',
  ].join(',');
  const out: (Fingerprint & { kind: string })[] = [];
  for (const el of Array.from(root.querySelectorAll(sel))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role');
    const type = el.getAttribute('type');
    const kind =
      role === 'combobox' ? 'combobox'
      : role === 'switch' ? 'switch'
      : role === 'checkbox' || type === 'checkbox' ? 'checkbox'
      : role === 'tab' ? 'tab'
      : tag === 'input' ? 'input'
      : tag === 'textarea' ? 'textarea'
      : tag === 'select' ? 'combobox'
      : tag === 'button' || role === 'button' ? 'button'
      : tag === 'a' || role === 'link' ? 'link'
      : tag === 'img' ? 'image'
      : /^h[1-3]$/.test(tag) ? 'heading'
      : 'text';
    out.push({ ...capture(el), kind });
  }
  return out;
}
