import type { Page, Request } from 'playwright';
import { ENV } from '../../config/env';
import { MemoryGraph } from './memoryGraph';

export interface ApiCall {
  kind: 'graphql' | 'rest';
  operation: string;
  method: string;
  url: string;
  status?: number;
  ms?: number;
  graphqlErrors?: string[];
  failed?: string;
}

/**
 * Watches every XHR/fetch the UI makes. Lets UI scenarios assert that no backend call failed
 * silently (a broken mutation behind a "successful" toast), and feeds API operations into the
 * memory graph so the agent knows which UI flows exercise which GraphQL operations.
 */
export class NetworkRecorder {
  readonly calls: ApiCall[] = [];
  private inflight = new Map<Request, { call: ApiCall; t0: number }>();

  constructor(private readonly memory = MemoryGraph.instance()) {}

  attach(page: Page) {
    page.on('request', (req) => {
      if (!['xhr', 'fetch'].includes(req.resourceType()) || !req.url().startsWith(ENV.apiUrl)) return;
      let operation = new URL(req.url()).pathname;
      let kind: ApiCall['kind'] = 'rest';
      if (operation.endsWith('/graphql')) {
        kind = 'graphql';
        try {
          operation = JSON.parse(req.postData() ?? '{}').operationName ?? 'anonymous';
        } catch {
          operation = 'unparsed';
        }
      }
      this.inflight.set(req, { call: { kind, operation, method: req.method(), url: req.url() }, t0: Date.now() });
    });
    page.on('requestfinished', async (req) => {
      const entry = this.inflight.get(req);
      if (!entry) return;
      this.inflight.delete(req);
      const res = await req.response().catch(() => null);
      entry.call.status = res?.status();
      entry.call.ms = Date.now() - entry.t0;
      if (entry.call.kind === 'graphql' && res) {
        try {
          const body = await res.json();
          if (body?.errors?.length) entry.call.graphqlErrors = body.errors.map((e: any) => e.message);
          const payload = body?.data && Object.values(body.data)[0];
          if (payload && typeof payload === 'object' && (payload as any).success === false)
            entry.call.graphqlErrors = [...(entry.call.graphqlErrors ?? []), `success=false: ${(payload as any).message ?? ''}`];
        } catch {
          /* non-json */
        }
      }
      this.calls.push(entry.call);
    });
    page.on('requestfailed', (req) => {
      const entry = this.inflight.get(req);
      if (!entry) return;
      this.inflight.delete(req);
      entry.call.failed = req.failure()?.errorText ?? 'failed';
      this.calls.push(entry.call);
    });
  }

  get pending() {
    return this.inflight.size;
  }

  /** Wait until no API request is in flight for `quietMs` (socket.io never idles, so networkidle is useless here). */
  async waitForIdle(page: Page, timeout = 15_000, quietMs = 400) {
    const end = Date.now() + timeout;
    let quietSince = Date.now();
    while (Date.now() < end) {
      if (this.inflight.size > 0) quietSince = Date.now();
      else if (Date.now() - quietSince >= quietMs) return;
      await page.waitForTimeout(100);
    }
  }

  errors(ignore: RegExp[] = [/whatsapp/i, /socket\.io/i]) {
    return this.calls.filter(
      (c) =>
        !ignore.some((r) => r.test(c.url) || r.test(c.operation)) &&
        // ERR_ABORTED = the app cancelled its own request (navigation / re-render), not a server failure
        ((c.failed && !/ERR_ABORTED/.test(c.failed)) || (c.status !== undefined && c.status >= 400) || (c.graphqlErrors?.length ?? 0) > 0),
    );
  }

  /** Persist per-operation stats and scenario→api edges. */
  record(scenarioId?: string) {
    for (const c of this.calls) {
      const id = `api:${c.kind}:${c.operation}`;
      this.memory.upsertNode(id, 'api', { kind: c.kind, method: c.method, lastStatus: c.status, lastMs: c.ms }, c.operation);
      this.memory.bump(id, 'api', 'calls');
      if (c.failed || c.graphqlErrors?.length || (c.status ?? 0) >= 400) this.memory.bump(id, 'api', 'errors');
      if (scenarioId) this.memory.addEdge(scenarioId, id, 'CALLS');
    }
  }
}
