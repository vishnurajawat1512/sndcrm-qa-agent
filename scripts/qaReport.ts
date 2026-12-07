/**
 * QA ticket report: merges Cucumber JSON results (newest result per scenario wins), groups them by
 * Jira ticket and lists the proposed bugs from a findings file (same format the jira-bugs skill
 * files from), with links to each failure's evidence bundle (screen recording + screenshots).
 *
 *   npx tsx scripts/qaReport.ts reports/qa-findings.json reports/a.json reports/b.json …
 * Writes reports/qa-report.html.
 */
import fs from 'fs';
import path from 'path';

const [findingsFile, ...resultFiles] = process.argv.slice(2);
const TICKETS: { key: string; title: string; features: RegExp }[] = [
  { key: 'SCRUM-434', title: 'Calling System', features: /07_calling|14_calling|14_phone/ },
  { key: 'SCRUM-435', title: 'Super Admin', features: /17_super_admin/ },
  { key: 'SCRUM-436', title: 'Job Scheduling and Dispatch', features: /08_job_scheduling|15_job_scheduling/ },
  { key: 'SCRUM-437', title: 'WhatsApp', features: /21_whatsapp/ },
  { key: 'SCRUM-438', title: 'Service Area', features: /18_service_area_module/ },
  { key: 'SCRUM-439', title: 'Reports and Dashboard', features: /19_reports/ },
  { key: 'SCRUM-440', title: 'Grids, Sorting and Filters', features: /20_grids/ },
  { key: 'SCRUM-290 / SCRUM-441', title: 'Login and Two-Factor Authentication', features: /16_two_factor/ },
];

type Scenario = { ticket: string; feature: string; name: string; line: number; status: 'passed' | 'failed' | 'skipped'; failedStep?: string; error?: string; evidence?: string; tags: string[]; when: number };
const scenarios = new Map<string, Scenario>();

/** Scenario names currently in a feature file (outline placeholders become wildcards). */
const currentNames = new Map<string, RegExp[]>();
function stillExists(uri: string, name: string) {
  const file = uri.replace(/14_phone\.feature$/, '14_calling_system.feature');
  if (!fs.existsSync(file)) return false;
  if (!currentNames.has(file)) {
    const titles = [...fs.readFileSync(file, 'utf8').matchAll(/^\s*Scenario(?: Outline)?:\s*(.+)$/gm)].map((m) => m[1].trim());
    currentNames.set(file, titles.map((t) => new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/<[^>]+>/g, '.+')}$`)));
  }
  return currentNames.get(file)!.some((r) => r.test(name));
}

const files = resultFiles.filter((f) => fs.existsSync(f) && fs.statSync(f).size > 0).sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
for (const file of files) {
  const when = fs.statSync(file).mtimeMs;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const feature of data) {
    const ticket = TICKETS.find((t) => t.features.test(feature.uri));
    if (!ticket) continue;
    for (const el of feature.elements ?? []) {
      if (el.type === 'background' || !stillExists(feature.uri, el.name)) continue;
      const steps = (el.steps ?? []).filter((st: any) => !st.hidden && !/^(Before|After)$/.test(String(st.keyword).trim()));
      const allSteps = el.steps ?? [];
      const failed = steps.find((s: any) => s.result?.status === 'failed');
      // A run that lost the network says nothing about the app: keep the earlier result.
      if (failed && /ERR_(INTERNET|NAME|NETWORK)|ENOTFOUND|ERR_TIMED_OUT|fetch failed|Timeout 45000ms exceeded/.test(failed.result?.error_message ?? '')) continue;
      const skippedAll = steps.length && steps.some((s: any) => s.result?.status === 'skipped') && !steps.some((s: any) => s.keyword?.trim() !== 'Given' && s.result?.status === 'passed');
      const evidence = allSteps
        .flatMap((s: any) => s.embeddings ?? [])
        .map((e: any) => (e.mime_type === 'text/plain' ? (() => { try { return Buffer.from(e.data, 'base64').toString(); } catch { return e.data; } })() : ''))
        .map((t: string) => (t.match(/^Evidence: (\S+)/) ?? [])[1])
        .find(Boolean);
      const key = `${feature.uri.replace(/14_phone/, '14_calling_system')}::${el.name}`;
      scenarios.set(key, {
        ticket: ticket.key,
        feature: feature.name,
        name: el.name,
        line: el.line,
        status: failed ? 'failed' : skippedAll ? 'skipped' : 'passed',
        failedStep: failed ? `${failed.keyword.trim()} ${failed.name}` : undefined,
        error: failed?.result?.error_message?.split('\n').filter((l: string) => !/^\s+at /.test(l)).slice(0, 6).join('\n'),
        evidence,
        tags: (el.tags ?? []).map((t: any) => t.name),
        when,
      });
    }
  }
}

const findings = findingsFile && fs.existsSync(findingsFile) ? JSON.parse(fs.readFileSync(findingsFile, 'utf8')) : { tickets: {} };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const rel = (p?: string) => (p ? path.relative('reports', p) : '');

const all = [...scenarios.values()];
const total = { passed: all.filter((s) => s.status === 'passed').length, failed: all.filter((s) => s.status === 'failed').length, skipped: all.filter((s) => s.status === 'skipped').length };
const bugCount = Object.values<any>(findings.tickets).reduce((n, t: any) => n + (t.bugs?.length ?? 0), 0);

const sections = TICKETS.map((t) => {
  const list = all.filter((s) => s.ticket === t.key).sort((a, b) => a.feature.localeCompare(b.feature) || a.line - b.line);
  const f = findings.tickets?.[t.key] ?? {};
  const p = list.filter((s) => s.status === 'passed').length, fl = list.filter((s) => s.status === 'failed').length, sk = list.filter((s) => s.status === 'skipped').length;
  const bugs = (f.bugs ?? []) as any[];
  return `
<section id="${esc(t.key)}">
  <h2>${esc(t.key)} · ${esc(t.title)}</h2>
  <p class="counts"><span class="pill pass">${p} passed</span> <span class="pill fail">${fl} failed</span> ${sk ? `<span class="pill skip">${sk} not run</span>` : ''} <span class="pill bug">${bugs.length} proposed bug${bugs.length === 1 ? '' : 's'}</span></p>
  ${f.summary ? `<p>${esc(f.summary)}</p>` : ''}
  ${bugs.length ? `<h3>Proposed bugs</h3>
  <table class="bugs"><thead><tr><th>#</th><th>Bug</th><th>Priority</th><th>Steps to reproduce</th><th>Expected / actual</th><th>Evidence</th></tr></thead><tbody>
  ${bugs.map((b, i) => `<tr><td>${i + 1}</td><td><b>${esc(b.summary)}</b>${b.links?.length ? `<br><small>Related: ${esc(b.links.join(', '))}</small>` : ''}${b.notes ? `<br><small>${esc(b.notes)}</small>` : ''}</td><td><span class="prio ${esc(String(b.priority).toLowerCase())}">${esc(b.priority)}</span></td><td><ol>${(b.steps ?? []).map((s: string) => `<li>${esc(s)}</li>`).join('')}</ol></td><td><b>Expected:</b> ${esc(b.expected)}<br><b>Actual:</b> ${esc(b.actual)}</td><td>${(b.evidence ?? []).map((e: string) => `<a href="${esc(rel(e))}">${esc(path.basename(e))}</a>`).join('<br>') || '—'}</td></tr>`).join('')}
  </tbody></table>` : ''}
  ${f.notTested?.length ? `<h3>Not tested / needs input</h3><ul>${f.notTested.map((n: string) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
  <h3>Scenarios executed</h3>
  <table class="scen"><thead><tr><th>Status</th><th>Scenario</th><th>Failure</th><th>Evidence</th></tr></thead><tbody>
  ${list.map((s) => `<tr class="${s.status}"><td><span class="pill ${s.status === 'passed' ? 'pass' : s.status === 'failed' ? 'fail' : 'skip'}">${s.status === 'skipped' ? 'not run' : s.status}</span></td><td>${esc(s.name)}<br><small>${esc(s.feature)} · line ${s.line}</small></td><td>${s.failedStep ? `<b>${esc(s.failedStep)}</b><pre>${esc(s.error)}</pre>` : ''}</td><td>${s.evidence ? `<a href="${esc(rel(s.evidence))}/recording.webm">recording</a> · <a href="${esc(rel(s.evidence))}/">screenshots</a>` : ''}</td></tr>`).join('')}
  </tbody></table>
</section>`;
}).join('');

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SND CRM QA Report</title>
<style>
:root{--bg:#f7f7f8;--card:#fff;--text:#1d1d1f;--muted:#6b7280;--line:#e5e7eb;--pass:#047857;--passbg:#d1fae5;--fail:#b91c1c;--failbg:#fee2e2;--skip:#92400e;--skipbg:#fef3c7;--bug:#4338ca;--bugbg:#e0e7ff}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:1200px;margin:0 auto;padding:24px 16px}
h1{margin:0 0 4px;font-size:26px}h2{margin:32px 0 6px;font-size:20px;border-bottom:2px solid var(--line);padding-bottom:6px}h3{font-size:15px;margin:18px 0 6px}
.meta{color:var(--muted)}.summary{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 16px;min-width:130px}.card b{display:block;font-size:24px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden;margin-bottom:8px}
th,td{text-align:left;vertical-align:top;padding:8px 10px;border-bottom:1px solid var(--line)}th{background:#f3f4f6;font-weight:600;font-size:13px}
td ol{margin:0;padding-left:18px}pre{white-space:pre-wrap;font-size:12px;color:var(--fail);margin:4px 0 0;max-height:120px;overflow:auto}
.pill{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:600}.pass{background:var(--passbg);color:var(--pass)}.fail{background:var(--failbg);color:var(--fail)}.skip{background:var(--skipbg);color:var(--skip)}.bug{background:var(--bugbg);color:var(--bug)}
.prio{font-weight:700}.prio.high{color:var(--fail)}.prio.medium{color:var(--skip)}.prio.low{color:var(--muted)}
nav a{margin-right:12px}small{color:var(--muted)}
@media (max-width:700px){table{display:block;overflow-x:auto}}
@media print{nav{display:none}a{color:inherit}}
</style></head><body><main>
<h1>SND CRM – QA report</h1>
<p class="meta">Staging (${esc(process.env.BASE_URL ?? '')}) · generated ${new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · Playwright + Cucumber suite</p>
<div class="summary"><div class="card"><b>${all.length}</b>scenarios</div><div class="card"><b style="color:var(--pass)">${total.passed}</b>passed</div><div class="card"><b style="color:var(--fail)">${total.failed}</b>failed</div><div class="card"><b style="color:var(--skip)">${total.skipped}</b>not run</div><div class="card"><b style="color:var(--bug)">${bugCount}</b>proposed bugs</div></div>
${findings.intro ? `<p>${esc(findings.intro)}</p>` : ''}
<nav>${TICKETS.map((t) => `<a href="#${esc(t.key)}">${esc(t.key.split(' ')[0])}</a>`).join('')}</nav>
${sections}
</main></body></html>`;

fs.writeFileSync('reports/qa-report.html', html);
// Machine-readable results per ticket (used by scripts/jira-comment-results.mjs).
const byTicket = Object.fromEntries(
  TICKETS.map((t) => [t.key, { title: t.title, scenarios: all.filter((s) => s.ticket === t.key).sort((a, b) => a.feature.localeCompare(b.feature) || a.line - b.line).map((s) => ({ name: s.name, feature: s.feature, status: s.status, failedStep: s.failedStep })) }]),
);
fs.writeFileSync('reports/qa-results.json', JSON.stringify(byTicket, null, 2));
console.log(`Wrote reports/qa-report.html: ${all.length} scenarios (${total.passed} passed, ${total.failed} failed, ${total.skipped} not run), ${bugCount} proposed bugs`);
