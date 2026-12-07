import fs from 'fs';
import path from 'path';
import type { Page } from 'playwright';
import { ENV } from '../../config/env';

/**
 * Bug evidence for UI scenarios: a screen recording, a screenshot after every step and a
 * `evidence.json` (feature, scenario, steps with their status, error, URL, backend errors).
 *
 *   EVIDENCE=failed  (default) keep the bundle only for failed scenarios
 *   EVIDENCE=all     keep it for every UI scenario (e.g. when re-running a bug to attach to Jira)
 *   EVIDENCE=off     record nothing
 *
 * Bundles land in reports/evidence/<feature>__<scenario>/ and are referenced from bug JSON files
 * used by scripts/jira-create-bugs.mjs (see .claude/skills/bug-evidence/SKILL.md).
 */
export const EVIDENCE_MODE = (process.env.EVIDENCE ?? 'failed').toLowerCase() as 'failed' | 'all' | 'off';
export const evidenceEnabled = EVIDENCE_MODE !== 'off';
export const VIDEO_SIZE = { width: 1440, height: 900 };

export interface EvidenceStep {
  index: number;
  keyword: string;
  text: string;
  status: string;
  screenshot?: string;
  url?: string;
  error?: string;
}

export const safeName = (s: string) => s.replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').slice(0, 70);

export class EvidenceRecorder {
  readonly dir: string;
  readonly steps: EvidenceStep[] = [];
  readonly startedAt = new Date();

  constructor(feature: string, scenario: string, line?: number) {
    this.dir = path.join(ENV.paths.reports, 'evidence', `${safeName(feature)}__${safeName(scenario)}${line ? `_L${line}` : ''}`);
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
  }

  /** Screenshot of the viewport after a step (full page for the failing step). */
  async step(page: Page | undefined, keyword: string, text: string, status: string, error?: string) {
    const index = this.steps.length + 1;
    const entry: EvidenceStep = { index, keyword: keyword.trim(), text, status, error: error?.split('\n').slice(0, 6).join('\n') };
    if (page && !page.isClosed()) {
      const file = `step-${String(index).padStart(2, '0')}-${status === 'FAILED' ? 'FAILED-' : ''}${safeName(text).slice(0, 40)}.png`;
      await page
        .screenshot({ path: path.join(this.dir, file), fullPage: status === 'FAILED', timeout: 10_000 })
        .then(() => (entry.screenshot = file))
        .catch(() => undefined);
      entry.url = page.url();
    }
    this.steps.push(entry);
  }

  /** Moves the recording into the bundle (call after the browser context has closed). */
  async saveVideo(video: { path(): Promise<string>; saveAs(p: string): Promise<void> } | null | undefined) {
    if (!video) return undefined;
    const target = path.join(this.dir, 'recording.webm');
    try {
      await video.saveAs(target);
      const raw = await video.path();
      if (raw !== target) fs.rmSync(raw, { force: true });
      return target;
    } catch {
      return undefined;
    }
  }

  write(meta: Record<string, unknown>) {
    const files = fs.readdirSync(this.dir).filter((f) => f !== 'evidence.json');
    const data = { ...meta, startedAt: this.startedAt.toISOString(), finishedAt: new Date().toISOString(), steps: this.steps, files: files.map((f) => path.join(this.dir, f)) };
    fs.writeFileSync(path.join(this.dir, 'evidence.json'), JSON.stringify(data, null, 2));
    return data;
  }

  discard() {
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}
