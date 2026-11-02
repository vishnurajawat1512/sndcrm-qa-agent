import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { ENV } from '../../config/env';

/** Stores per-page baselines (text signatures, logo images) under baselines/<env>/<page>/. */
export class BaselineStore {
  constructor(private readonly root = ENV.paths.baselines) {}

  private file(page: string, name: string) {
    const p = path.join(this.root, page, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    return p;
  }

  readJson<T>(page: string, name: string): T | undefined {
    const f = this.file(page, `${name}.json`);
    return fs.existsSync(f) && !ENV.updateBaseline ? JSON.parse(fs.readFileSync(f, 'utf8')) : undefined;
  }

  writeJson(page: string, name: string, data: unknown) {
    fs.writeFileSync(this.file(page, `${name}.json`), JSON.stringify(data, null, 2));
  }

  /**
   * Compares a PNG to its baseline. First run (or UPDATE_BASELINE=true) records the baseline.
   * Returns the ratio of differing pixels (0 = identical) and writes a diff image when they differ.
   */
  compareImage(page: string, name: string, actual: Buffer): { created: boolean; diffRatio: number; diffPath?: string; sizeChanged?: boolean } {
    const f = this.file(page, `${name}.png`);
    if (!fs.existsSync(f) || ENV.updateBaseline) {
      fs.writeFileSync(f, actual);
      return { created: true, diffRatio: 0 };
    }
    const base = PNG.sync.read(fs.readFileSync(f));
    const cur = PNG.sync.read(actual);
    if (base.width !== cur.width || base.height !== cur.height) {
      const p = path.join(ENV.paths.reports, 'visual', page, `${name}.actual.png`);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, actual);
      return { created: false, diffRatio: 1, sizeChanged: true, diffPath: p };
    }
    const diff = new PNG({ width: base.width, height: base.height });
    const pixels = pixelmatch(base.data, cur.data, diff.data, base.width, base.height, { threshold: 0.15 });
    const ratio = pixels / (base.width * base.height);
    let diffPath: string | undefined;
    if (pixels > 0) {
      diffPath = path.join(ENV.paths.reports, 'visual', page, `${name}.diff.png`);
      fs.mkdirSync(path.dirname(diffPath), { recursive: true });
      fs.writeFileSync(diffPath, PNG.sync.write(diff));
    }
    return { created: false, diffRatio: ratio, diffPath };
  }
}
