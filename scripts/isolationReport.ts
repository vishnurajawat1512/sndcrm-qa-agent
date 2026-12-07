/**
 * Builds reports/isolation-report.html from one or more cucumber JSON results of the isolation suite.
 * Later files win for the same scenario (feature + name), so a rerun replaces the earlier result.
 *
 *   npx tsx scripts/isolationReport.ts reports/isolation-run.json [reports/isolation-rerun-ui.json …]
 */
import fs from 'node:fs';
import path from 'node:path';

type Embedding = { mime_type: string; data: string };
type Step = { keyword?: string; name?: string; result?: { status: string; duration?: number; error_message?: string }; embeddings?: Embedding[] };
type Element = { name: string; type?: string; steps: Step[]; tags?: { name: string }[] };
type Feature = { uri: string; name: string; elements: Element[] };

type Row = { operation: string; outcome: string; detail: string; title: string };
type Scenario = {
  file: string;
  feature: string;
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  seconds: number;
  error?: string;
  rows: Row[];
  notes: string[];
  screenshot?: string;
  source: string;
};

const AREAS: Record<string, { area: string; cases: string }> = {
  '01_service_area_boundaries': { area: 'Service areas for the same ZIP', cases: 'CFG-01' },
  '02_shared_number_jobs': { area: 'Shared caller number, separate clients and jobs', cases: 'UI-01, RBAC-03' },
  '03_api_reads_by_id': { area: 'API: read the other franchisee by ID', cases: 'API-01' },
  '04_api_tampered_franchisee': { area: 'API: other franchisee named in the request', cases: 'API-01, UI-03, REP-01' },
  '05_api_writes': { area: 'API: change or delete the other franchisee’s records', cases: 'API-02' },
  '06_totals_and_change_signals': { area: 'Totals and live-update signals', cases: 'REP-01, RT-01, RT-02' },
  '07_caller_lists': { area: 'Do Not Call and blocked callers', cases: 'MSG-02' },
  '08_super_admin_boundary': { area: 'Super Admin boundary', cases: 'SA-01, SA-02' },
  '09_role_permissions': { area: 'Role permissions (Price Book)', cases: 'RBAC-02' },
  '10_franchisee_switching': { area: 'Switching franchisee in the web app', cases: 'CTX-01, CTX-02, UI-02, UI-03' },
  '11_direct_links': { area: 'Direct links to the other franchisee’s job', cases: 'LINK-01' },
};

/**
 * Write-ups for known failures. A finding is shown only when the run actually contains it
 * (a LEAK row for `operation`, or a failing scenario whose error matches `errorMatch`).
 */
type Finding = {
  title: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Question';
  operation?: string;
  errorMatch?: RegExp;
  impact: string;
  steps: string[];
  expected: string;
  actual: string;
};

const FINDINGS: Finding[] = [
  {
    title: 'Global search returns another franchisee’s clients and jobs',
    severity: 'Critical',
    operation: 'globalSearch',
    impact:
      'A user working in franchisee A can search franchisee B’s clients and jobs by changing the franchiseeId in the request. Client names and record IDs are exposed. Any franchisee could read another’s customer list.',
    steps: [
      'Sign in as a user who belongs to A and B (here: the shared Dispatcher/Manager user, or the franchisee admin) and select franchisee A.',
      'Note the name of a client that exists only in franchisee B.',
      'Send the globalSearch GraphQL query with header x-franchisee-id = A, but argument franchiseeId = B and search = the B client’s name (dev tools → replay, or Postman).',
    ],
    expected: 'Request refused with “You do not have access to this franchisee”, as listJobsByFranchisee, listClientsByFranchisee and every other franchisee-scoped list already do.',
    actual: 'The response contains B’s client name plus B’s client and job IDs. Reproduced 4/4: shared user and admin, A→B and B→A.',
  },
  {
    title: 'Service areas of another franchisee can be listed',
    severity: 'High',
    operation: 'getServiceAreasByFranchiseeId',
    impact: 'Franchisee A can list franchisee B’s service areas (names, ZIP codes, map boundaries). This exposes B’s territory and business setup.',
    steps: [
      'Sign in as a user of A and B, select franchisee A.',
      'Send getServiceAreasByFranchiseeId with header x-franchisee-id = A and argument franchiseeId = B.',
    ],
    expected: 'Refused with “You do not have access to this franchisee”.',
    actual: 'B’s service areas are returned. Reproduced 4/4 (both users, both directions).',
  },
  {
    title: 'Service area of another franchisee can be read by ID',
    severity: 'High',
    operation: 'getServiceAreaById',
    impact: 'Anyone who obtains a service-area ID from franchisee B can read the full record while working in A.',
    steps: [
      'Sign in as a user of A and B, select franchisee A.',
      'Take the serviceAreaId of a service area that belongs to B.',
      'Send getServiceAreaById(serviceAreaId) with header x-franchisee-id = A.',
    ],
    expected: '“Resource not found”, as getJobByJobId, getClientById and the other 11 ID-based reads return.',
    actual: 'B’s service area is returned (ID and name). Reproduced 4/4.',
  },
  {
    title: 'Franchisee switches are not written to the audit log',
    severity: 'Medium',
    errorMatch: /CreateActivityLog/,
    impact:
      'Every franchisee switch in the web app sends a “Switched franchisee” activity log that the server rejects, so switches between franchisees leave no audit trail (relevant to the Super Admin audit log check, SA-01).',
    steps: [
      'Sign in as a user with access to two franchisees.',
      'Switch franchisee from the profile menu in the sidebar.',
      'In dev tools → Network, find the CreateActivityLog GraphQL request.',
    ],
    expected: 'The activity log is saved.',
    actual:
      'Response: “Missing required fields”, although the request sends every field the GraphQL schema marks as required (franchiseeId, userId, severity, actionType, entityType, actionStatus, category, activityTitle, description). The server is validating a field the schema does not declare.',
  },
  {
    title: 'Manager cannot open job pages but can read the job through the API',
    severity: 'Question',
    errorMatch: /JobDetail\.heading/,
    impact:
      'In franchisee B the shared user (Manager) sees jobs in the Jobs list, but every job page shows “Access Denied”, even after a reload. The API returns the same job to the same user. Either the page guard or the API disagrees with the Manager permissions.',
    steps: [
      'Sign in as a user whose role in the selected franchisee is Manager.',
      'Open Jobs and click a job, or open /<franchiseeId>/dashboard/jobs/<number>.',
    ],
    expected: 'To confirm with the product owner: should Managers open job pages? If not, the API should refuse the job too.',
    actual: '“Access Denied — You do not have permission to access this page.” The API getJobByJobNumber returns the job for the same user.',
  },
];

const decode = (e: Embedding) => {
  if (e.mime_type.startsWith('image/')) return e.data;
  try {
    return Buffer.from(e.data, 'base64').toString('utf8');
  } catch {
    return e.data;
  }
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const firstLine = (s = '') =>
  s
    .replace(/\n\s+at .*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);

function parse(file: string): Scenario[] {
  const features: Feature[] = JSON.parse(fs.readFileSync(file, 'utf8'));
  const out: Scenario[] = [];
  for (const f of features) {
    const stem = path.basename(f.uri, '.feature');
    for (const el of f.elements) {
      if (el.type === 'background') continue;
      const statuses = el.steps.map((s) => s.result?.status);
      const status = statuses.includes('failed') ? 'failed' : statuses.some((s) => s === 'skipped' || s === 'undefined' || s === 'pending') ? 'skipped' : 'passed';
      const failed = el.steps.find((s) => s.result?.status === 'failed');
      const rows: Row[] = [];
      const notes: string[] = [];
      let screenshot: string | undefined;
      for (const st of el.steps) {
        for (const e of st.embeddings ?? []) {
          if (e.mime_type === 'image/png') {
            if (st === failed) screenshot = e.data;
            continue;
          }
          const text = decode(e);
          const lines = text.split('\n');
          const table = lines.slice(1).map((l) => l.match(/^(\S+(?: \([^)]*\))?)\s{2,}(denied|no foreign data|LEAK|inconclusive)\s{2,}(.*)$/));
          if (table.length && table.every(Boolean)) {
            for (const m of table) rows.push({ title: lines[0], operation: m![1], outcome: m![2], detail: m![3] });
          } else if (!/^Trace: |^Backend errors during scenario/.test(text)) {
            notes.push(text.slice(0, 1200));
          }
        }
      }
      out.push({
        file: stem,
        feature: f.name,
        name: el.name,
        status,
        seconds: Math.round(el.steps.reduce((t, s) => t + (s.result?.duration ?? 0), 0) / 1e9),
        error: failed ? `${failed.keyword ?? ''}${failed.name ?? ''} → ${firstLine(failed.result?.error_message)}` : undefined,
        rows,
        notes,
        screenshot,
        source: path.basename(file),
      });
    }
  }
  return out;
}

const inputs = process.argv.slice(2);
if (!inputs.length) throw new Error('Pass at least one cucumber JSON file');
const byKey = new Map<string, Scenario>();
for (const file of inputs) for (const s of parse(file)) byKey.set(`${s.file}::${s.name}`, s);
const scenarios = [...byKey.values()].sort((a, b) => a.file.localeCompare(b.file));

const count = (st: Scenario['status']) => scenarios.filter((s) => s.status === st).length;
const leaks = scenarios.flatMap((s) => s.rows.filter((r) => r.outcome === 'LEAK').map((r) => ({ ...r, scenario: s })));
const inconclusive = scenarios.flatMap((s) => s.rows.filter((r) => r.outcome === 'inconclusive').map((r) => ({ ...r, scenario: s })));
const leakOps = [...new Set(leaks.map((l) => l.operation))];
const seenIn = (f: Finding) =>
  f.operation
    ? [...new Set(leaks.filter((l) => l.operation === f.operation).map((l) => l.scenario))]
    : scenarios.filter((s) => s.status === 'failed' && f.errorMatch!.test(s.error ?? ''));
const activeFindings = FINDINGS.map((f) => ({ ...f, scenarios: seenIn(f) })).filter((f) => f.scenarios.length);
const otherFailures = scenarios.filter(
  (s) => s.status === 'failed' && !s.rows.some((r) => r.outcome === 'LEAK') && !activeFindings.some((f) => f.scenarios.includes(s)),
);
const findingCards = activeFindings
  .map(
    (f, i) => `<section class="finding"><h3><span class="sev ${f.severity}">${f.severity}</span> ${i + 1}. ${esc(f.title)}</h3>
<p>${esc(f.impact)}</p>
<h4>Steps to reproduce</h4><ol>${f.steps.map((st) => `<li>${esc(st)}</li>`).join('')}</ol>
<div class="ea"><div><h4>Expected</h4><p>${esc(f.expected)}</p></div><div><h4>Actual</h4><p>${esc(f.actual)}</p></div></div>
<p class="sub">Seen in: ${f.scenarios.map((s) => `${esc(s.name)} (${s.file})`).join('; ')}</p></section>`,
  )
  .join('');

const areaRows = Object.entries(AREAS)
  .map(([stem, meta]) => {
    const list = scenarios.filter((s) => s.file === stem);
    if (!list.length) return '';
    const p = list.filter((s) => s.status === 'passed').length;
    const f = list.filter((s) => s.status === 'failed').length;
    const k = list.filter((s) => s.status === 'skipped').length;
    const state = f ? 'fail' : k && !p ? 'skip' : 'pass';
    return `<tr><td><span class="dot ${state}"></span>${esc(meta.area)}<div class="sub">${stem}.feature</div></td><td>${meta.cases}</td><td class="n">${list.length}</td><td class="n">${p}</td><td class="n ${f ? 'bad' : ''}">${f}</td><td class="n">${k}</td></tr>`;
  })
  .join('');

const leakRows = leakOps
  .map((op) => {
    const hits = leaks.filter((l) => l.operation === op);
    const runs = hits.map((h) => esc(h.title)).join('<br>');
    return `<tr><td><code>${esc(op)}</code></td><td>${hits.length}</td><td>${runs}</td><td class="mono">${esc(hits[0].detail)}</td></tr>`;
  })
  .join('');

const scenarioRows = scenarios
  .map((s) => {
    const table = s.rows.length
      ? `<table class="inner"><tr><th>Request</th><th>Outcome</th><th>Detail</th></tr>${s.rows
          .map((r) => `<tr><td><code>${esc(r.operation)}</code></td><td><span class="tag ${r.outcome.replace(/ /g, '-')}">${esc(r.outcome)}</span></td><td>${esc(r.detail)}</td></tr>`)
          .join('')}</table>`
      : '';
    const notes = s.notes.map((n) => `<pre>${esc(n)}</pre>`).join('');
    const shot = s.screenshot ? `<img alt="Screenshot at the failing step" src="data:image/png;base64,${s.screenshot}">` : '';
    const err = s.error ? `<p class="err">${esc(s.error)}</p>` : '';
    const open = s.status === 'failed' ? ' open' : '';
    return `<details class="sc ${s.status}"${open}><summary><span class="dot ${s.status === 'passed' ? 'pass' : s.status === 'failed' ? 'fail' : 'skip'}"></span><span class="sname">${esc(s.name)}</span><span class="meta">${s.file} · ${s.seconds}s${s.source !== path.basename(inputs[0]) ? ' · rerun' : ''}</span></summary>${err}${table}${notes}${shot}</details>`;
  })
  .join('');

const generated = new Date().toISOString().slice(0, 16).replace('T', ' ');
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Isolation Test Report</title>
<style>
:root{--bg:#f7f7f5;--card:#fff;--ink:#1c1c1a;--mute:#6b6a66;--line:#e4e2dc;--pass:#2f7d4f;--fail:#b3261e;--skip:#8a6d1d;--leak-bg:#fbebeb;--ok-bg:#e5f4e4;--warn-bg:#f9eeda}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--card:#1f1f1d;--ink:#ecebe7;--mute:#a19f99;--line:#34332f;--pass:#6cc58f;--fail:#f08a80;--skip:#e0bf68;--leak-bg:#3a1f1d;--ok-bg:#1d3324;--warn-bg:#3a3020}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:1100px;margin:0 auto;padding:32px 16px 64px}h1{font-size:28px;margin:0 0 4px}h2{font-size:19px;margin:36px 0 10px}
.by{color:var(--mute);margin-bottom:20px}.lead{font-size:17px;max-width:800px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:20px 0}
.tile{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}.tile b{display:block;font-size:28px}.tile span{color:var(--mute);font-size:13px}
.tile.bad b{color:var(--fail)}.tile.good b{color:var(--pass)}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden}
th,td{text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mute)}
td.n{text-align:right;font-variant-numeric:tabular-nums}td.bad{color:var(--fail);font-weight:600}.sub{color:var(--mute);font-size:12px}
.wrap{overflow-x:auto}.mono,code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:8px;vertical-align:1px}.dot.pass{background:var(--pass)}.dot.fail{background:var(--fail)}.dot.skip{background:var(--skip)}
details.sc{background:var(--card);border:1px solid var(--line);border-radius:10px;margin:8px 0;padding:0 14px}
details.sc summary{cursor:pointer;padding:11px 0;display:flex;gap:6px;align-items:baseline;flex-wrap:wrap}.sname{font-weight:600}.meta{color:var(--mute);font-size:12.5px;margin-left:auto}
.err{background:var(--leak-bg);padding:8px 10px;border-radius:6px;font-family:ui-monospace,Menlo,monospace;font-size:12.5px;white-space:pre-wrap;word-break:break-word}
table.inner{margin:8px 0 12px}pre{white-space:pre-wrap;word-break:break-word;background:var(--bg);padding:8px 10px;border-radius:6px}
img{max-width:100%;border:1px solid var(--line);border-radius:6px;margin:8px 0 14px}
.tag{padding:1px 7px;border-radius:999px;font-size:12px}.tag.LEAK{background:var(--leak-bg);color:var(--fail);font-weight:600}.tag.denied{background:var(--ok-bg);color:var(--pass)}.tag.no-foreign-data{background:var(--ok-bg);color:var(--pass)}.tag.inconclusive{background:var(--warn-bg);color:var(--skip)}
ul,ol{padding-left:20px}
.finding{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:4px 18px 10px;margin:12px 0;break-inside:avoid}
.finding h3{font-size:16px;margin:14px 0 6px}.finding h4{font-size:13px;margin:12px 0 4px;color:var(--mute);text-transform:uppercase;letter-spacing:.04em}
.ea{display:grid;grid-template-columns:1fr 1fr;gap:16px}@media (max-width:640px){.ea{grid-template-columns:1fr}}
.sev{font-size:12px;padding:2px 8px;border-radius:999px;margin-right:6px;vertical-align:2px}
.sev.Critical{background:var(--fail);color:#fff}.sev.High{background:var(--leak-bg);color:var(--fail)}.sev.Medium{background:var(--warn-bg);color:var(--skip)}.sev.Question{background:var(--line);color:var(--ink)}
@media print{body{background:#fff}main{padding:0}details.sc{break-inside:avoid}}
</style></head><body><main>
<h1>Cross-Franchisee Isolation Test Report</h1>
<div class="by">Staging · generated ${generated} · from ${inputs.map((i) => esc(path.basename(i))).join(', ')}</div>
<p class="lead">${count('failed') ? `${count('failed')} of ${scenarios.length} scenarios failed.` : `All ${scenarios.length} scenarios passed.`} ${
  leakOps.length
    ? `<b>${leakOps.length} request${leakOps.length > 1 ? 's' : ''} returned the other franchisee’s data</b> (${leakOps.map((o) => `<code>${esc(o)}</code>`).join(', ')}), in every direction and identity tested.`
    : 'No request returned the other franchisee’s data.'
}</p>
<div class="tiles">
<div class="tile"><b>${scenarios.length}</b><span>scenarios</span></div>
<div class="tile good"><b>${count('passed')}</b><span>passed</span></div>
<div class="tile ${count('failed') ? 'bad' : ''}"><b>${count('failed')}</b><span>failed</span></div>
<div class="tile"><b>${count('skipped')}</b><span>skipped</span></div>
<div class="tile ${leakOps.length ? 'bad' : 'good'}"><b>${leakOps.length}</b><span>leaking requests</span></div>
</div>
<h2>Results by area</h2>
<div class="wrap"><table><tr><th>Area</th><th>Plan cases</th><th>Scenarios</th><th>Passed</th><th>Failed</th><th>Skipped</th></tr>${areaRows}</table></div>
<h2>Data leaks</h2>
${leakOps.length ? `<div class="wrap"><table><tr><th>Request</th><th>Runs leaking</th><th>Who / direction</th><th>Example evidence</th></tr>${leakRows}</table></div>` : '<p>None found.</p>'}
${findingCards ? `<h2>Failure details</h2><p class="sub">Severity is a suggestion for triage. Each item below is ready to log as a separate Bug linked to the ticket.</p>${findingCards}` : ''}
<h2>Other failures</h2>
${otherFailures.length ? `<ul>${otherFailures.map((s) => `<li><b>${esc(s.name)}</b> <span class="sub">(${s.file})</span><br><span class="mono">${esc(s.error ?? '')}</span></li>`).join('')}</ul>` : '<p>None.</p>'}
${inconclusive.length ? `<h2>Inconclusive checks</h2><ul>${inconclusive.map((r) => `<li><code>${esc(r.operation)}</code> — ${esc(r.title)}: ${esc(r.detail)}</li>`).join('')}</ul>` : ''}
<h2>All scenarios</h2>
${scenarioRows}
</main><script>addEventListener('beforeprint',()=>document.querySelectorAll('details').forEach((d)=>d.setAttribute('open','')));</script></body></html>`;

const outFile = path.join('reports', 'isolation-report.html');
fs.writeFileSync(outFile, html);
console.log(`Wrote ${outFile}: ${scenarios.length} scenarios, ${count('passed')} passed, ${count('failed')} failed, ${count('skipped')} skipped, ${leakOps.length} leaking request(s)`);
