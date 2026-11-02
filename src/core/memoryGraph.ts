import fs from 'fs';
import path from 'path';
import { ENV } from '../../config/env';

/**
 * Persistent knowledge graph shared by test runs and the MCP agent.
 *
 * Node types used across the framework:
 *   page, element, locator, scenario, run, api, data, requirement, failure
 * Edge types:
 *   HAS_ELEMENT, HEALED_TO, VISITS, USES, CALLS, FAILED_AT, CREATED, VERIFIED, IN_RUN
 *
 * The graph is what makes regression "efficient": it answers which scenarios touch
 * a changed page/element (impact analysis), which elements are unstable (heal history),
 * and which scenarios failed recently (risk ranking).
 */
export interface GNode {
  id: string;
  type: string;
  label?: string;
  props: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface GEdge {
  from: string;
  to: string;
  type: string;
  props: Record<string, any>;
  count: number;
  firstAt: string;
  lastAt: string;
}

interface GraphFile {
  version: 1;
  nodes: Record<string, GNode>;
  edges: Record<string, GEdge>;
}

const edgeKey = (from: string, to: string, type: string) => `${from}|${type}|${to}`;
const now = () => new Date().toISOString();

export class MemoryGraph {
  private static shared?: MemoryGraph;
  private data: GraphFile = { version: 1, nodes: {}, edges: {} };
  private dirty = false;

  constructor(private file = ENV.paths.memory) {
    this.load();
  }

  static instance(): MemoryGraph {
    return (this.shared ??= new MemoryGraph());
  }

  load() {
    if (fs.existsSync(this.file)) {
      try {
        this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      } catch {
        this.data = { version: 1, nodes: {}, edges: {} };
      }
    }
  }

  /** Merge with whatever is on disk (other parallel workers) and write atomically. */
  flush() {
    if (!this.dirty) return;
    const disk = fs.existsSync(this.file) ? new MemoryGraph(this.file).data : undefined;
    if (disk) {
      for (const [id, n] of Object.entries(disk.nodes)) {
        const mine = this.data.nodes[id];
        if (!mine || mine.updatedAt < n.updatedAt) this.data.nodes[id] = mine ? { ...n, props: { ...mine.props, ...n.props } } : n;
      }
      for (const [k, e] of Object.entries(disk.edges)) {
        const mine = this.data.edges[k];
        if (!mine) this.data.edges[k] = e;
        else if (mine.lastAt < e.lastAt) this.data.edges[k] = { ...e, count: Math.max(e.count, mine.count) };
      }
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
    this.dirty = false;
  }

  upsertNode(id: string, type: string, props: Record<string, any> = {}, label?: string): GNode {
    const existing = this.data.nodes[id];
    const node: GNode = existing
      ? { ...existing, label: label ?? existing.label, props: { ...existing.props, ...props }, updatedAt: now() }
      : { id, type, label, props, createdAt: now(), updatedAt: now() };
    this.data.nodes[id] = node;
    this.dirty = true;
    return node;
  }

  getNode(id: string): GNode | undefined {
    return this.data.nodes[id];
  }

  removeNode(id: string) {
    delete this.data.nodes[id];
    for (const k of Object.keys(this.data.edges)) {
      const e = this.data.edges[k];
      if (e.from === id || e.to === id) delete this.data.edges[k];
    }
    this.dirty = true;
  }

  addEdge(from: string, to: string, type: string, props: Record<string, any> = {}): GEdge {
    const k = edgeKey(from, to, type);
    const e = this.data.edges[k];
    const edge: GEdge = e
      ? { ...e, props: { ...e.props, ...props }, count: e.count + 1, lastAt: now() }
      : { from, to, type, props, count: 1, firstAt: now(), lastAt: now() };
    this.data.edges[k] = edge;
    this.dirty = true;
    return edge;
  }

  /** Increment numeric counters on a node's props (e.g. resolved/healed/failed). */
  bump(id: string, type: string, counter: string, by = 1) {
    const n = this.upsertNode(id, type);
    n.props[counter] = (n.props[counter] ?? 0) + by;
  }

  edges(filter: Partial<Pick<GEdge, 'from' | 'to' | 'type'>> = {}): GEdge[] {
    return Object.values(this.data.edges).filter(
      (e) => (!filter.from || e.from === filter.from) && (!filter.to || e.to === filter.to) && (!filter.type || e.type === filter.type),
    );
  }

  nodes(type?: string, predicate: (n: GNode) => boolean = () => true): GNode[] {
    return Object.values(this.data.nodes).filter((n) => (!type || n.type === type) && predicate(n));
  }

  neighbors(id: string, edgeType?: string, direction: 'out' | 'in' | 'both' = 'out'): GNode[] {
    const ids = new Set<string>();
    for (const e of Object.values(this.data.edges)) {
      if (edgeType && e.type !== edgeType) continue;
      if ((direction === 'out' || direction === 'both') && e.from === id) ids.add(e.to);
      if ((direction === 'in' || direction === 'both') && e.to === id) ids.add(e.from);
    }
    return [...ids].map((i) => this.data.nodes[i]).filter(Boolean);
  }

  // ---------- higher level queries used by the agent ----------

  /** Scenarios that touched any of the given pages/elements (ids like "page:Login" or "element:Login.emailInput"). */
  impactedScenarios(targets: string[]): { scenario: string; feature?: string; via: string[] }[] {
    const out = new Map<string, { scenario: string; feature?: string; via: string[] }>();
    for (const t of targets) {
      const ids = new Set([t]);
      if (t.startsWith('page:')) this.neighbors(t, 'HAS_ELEMENT').forEach((n) => ids.add(n.id));
      for (const id of ids) {
        for (const s of this.neighbors(id, undefined, 'in').filter((n) => n.type === 'scenario')) {
          const entry = out.get(s.id) ?? { scenario: s.label ?? s.id, feature: s.props.feature as string | undefined, via: [] as string[] };
          entry.via.push(id);
          out.set(s.id, entry);
        }
      }
    }
    return [...out.values()];
  }

  /** Scenarios ordered by recent failure rate and heal count – run these first. */
  riskRankedScenarios(limit = 20) {
    return this.nodes('scenario')
      .map((s) => {
        const runs = s.props.runs ?? 0;
        const fails = s.props.failed ?? 0;
        const heals = this.edges({ from: s.id, type: 'USES' }).reduce(
          (acc, e) => acc + (this.getNode(e.to)?.props.healed ?? 0),
          0,
        );
        const recentFail = s.props.lastStatus === 'FAILED' ? 1 : 0;
        return { scenario: s.label ?? s.id, feature: s.props.feature, runs, fails, heals, score: recentFail * 3 + (runs ? fails / runs : 0) * 2 + Math.min(heals, 5) * 0.2 };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  unstableElements(limit = 20) {
    return this.nodes('element')
      .map((n) => ({ id: n.id, healed: n.props.healed ?? 0, failed: n.props.failed ?? 0, resolved: n.props.resolved ?? 0, lastHealedTo: n.props.lastHealedTo }))
      .filter((e) => e.healed + e.failed > 0)
      .sort((a, b) => b.healed + b.failed * 2 - (a.healed + a.failed * 2))
      .slice(0, limit);
  }

  stats() {
    const byType: Record<string, number> = {};
    for (const n of Object.values(this.data.nodes)) byType[n.type] = (byType[n.type] ?? 0) + 1;
    const edgeTypes: Record<string, number> = {};
    for (const e of Object.values(this.data.edges)) edgeTypes[e.type] = (edgeTypes[e.type] ?? 0) + 1;
    return { file: this.file, nodes: Object.keys(this.data.nodes).length, edges: Object.keys(this.data.edges).length, byType, edgeTypes };
  }

  snapshot(): GraphFile {
    return this.data;
  }
}
