// Posts a "QA test results" comment on each tested QA ticket: summary, counts, bugs filed (linked),
// what was not tested, and every scenario executed with its result.
//   node scripts/jira-comment-results.mjs [--post] [--only SCRUM-434,SCRUM-435]
// Reads reports/qa-results.json (scripts/qaReport.ts), reports/qa-findings.json and
// reports/jira-created.json (scripts/jira-create-bugs.mjs). Prints the comments unless --post is given.
// Never deletes or edits existing comments.
import fs from "node:fs";
import "dotenv/config";

const post = process.argv.includes("--post");
const update = process.argv.includes("--update");
const postedFile = "reports/jira-comments.json";
const posted = fs.existsSync(postedFile) ? JSON.parse(fs.readFileSync(postedFile, "utf8")) : {};
const onlyIdx = process.argv.indexOf("--only");
const only = onlyIdx > 0 ? process.argv[onlyIdx + 1].split(",") : undefined;
const baseUrl = process.env.JIRA_BASE_URL;
const auth = `Basic ${Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString("base64")}`;
const results = JSON.parse(fs.readFileSync("reports/qa-results.json", "utf8"));
const findings = JSON.parse(fs.readFileSync("reports/qa-findings.json", "utf8"));
const created = fs.existsSync("reports/jira-created.json") ? JSON.parse(fs.readFileSync("reports/jira-created.json", "utf8")) : {};
const extra = JSON.parse(fs.existsSync("reports/qa-comment-extra.json") ? fs.readFileSync("reports/qa-comment-extra.json", "utf8") : "{}");

const text = (value, marks) => ({ type: "text", text: value, ...(marks ? { marks } : {}) });
const p = (...content) => ({ type: "paragraph", content });
const h = (value, level = 3) => ({ type: "heading", attrs: { level }, content: [text(value)] });
const bullets = (items) => ({ type: "bulletList", content: items.map((i) => ({ type: "listItem", content: [p(...(Array.isArray(i) ? i : [text(i)]))] })) });
const link = (key) => ({ type: "inlineCard", attrs: { url: `${baseUrl}/browse/${key}` } });
const cell = (content, header = false) => ({ type: header ? "tableHeader" : "tableCell", content: [p(...(Array.isArray(content) ? content : [text(String(content))]))] });
const table = (headers, rows) => ({ type: "table", attrs: { isNumberColumnEnabled: false, layout: "default" }, content: [{ type: "tableRow", content: headers.map((x) => cell(x, true)) }, ...rows.map((r) => ({ type: "tableRow", content: r.map((c) => cell(c)) }))] });
const STATUS = { passed: "✅ Passed", failed: "❌ Failed", skipped: "⏸ Not run" };

// Ticket keys in results may be combined ("SCRUM-290 / SCRUM-441"): comment on each.
const targets = [];
for (const [key, r] of Object.entries(results)) for (const k of key.split(" / ")) targets.push({ jira: k.trim(), group: key, r });

for (const { jira, group, r } of targets) {
  if (only && !only.includes(jira)) continue;
  const f = findings.tickets[group] ?? {};
  const scen = r.scenarios;
  const n = (s) => scen.filter((x) => x.status === s).length;
  const bugs = (f.bugs ?? []).map((b) => ({ ...b, key: created[b.id] }));
  const ex = extra[group] ?? {};
  const doc = {
    type: "doc",
    version: 1,
    content: [
      h("QA test results – 16–17 Nov 2026", 2),
      ...(f.summary ? [p(text(f.summary))] : []),
      p(text("Result: ", [{ type: "strong" }]), text(`${scen.length} scenarios – ${n("passed")} passed, ${n("failed")} failed${n("skipped") ? `, ${n("skipped")} not run` : ""}.`)),
      ...(bugs.length || ex.existingBugs?.length
        ? [h("Bugs"), table(["Bug", "Priority", "Summary"], [
            ...bugs.map((b) => [b.key ? [link(b.key)] : "(not filed)", b.priority, b.summary]),
            ...(ex.existingBugs ?? []).map((b) => [[link(b.key)], b.priority, `${b.summary} (filed earlier)`]),
          ])]
        : [p(text("No bugs found."))]),
      ...(f.notTested?.length ? [h("Pending"), bullets(f.notTested)] : []),
      h("Scenarios executed"),
      table(["#", "Scenario", "Result", "Failed at"], scen.map((s, i) => [String(i + 1), s.name, STATUS[s.status] ?? s.status, s.failedStep ?? "—"])),
    ],
  };
  if (!post && !update) {
    console.log(`--- ${jira}: ${scen.length} scenarios (${n("passed")} passed / ${n("failed")} failed), bugs: ${bugs.map((b) => b.key ?? `${b.id}(not filed)`).join(", ") || "none"}`);
    continue;
  }
  // --update edits the comment posted earlier (reports/jira-comments.json); --post adds a new one.
  const existing = update ? posted[jira] : undefined;
  if (update && !existing) { console.log(`${jira}: no earlier comment recorded, skipped`); continue; }
  const url = existing ? `${baseUrl}/rest/api/3/issue/${jira}/comment/${existing}` : `${baseUrl}/rest/api/3/issue/${jira}/comment`;
  const res = await fetch(url, { method: existing ? "PUT" : "POST", headers: { authorization: auth, accept: "application/json", "content-type": "application/json" }, body: JSON.stringify({ body: doc }) });
  const body = await res.text();
  if (!res.ok) throw new Error(`${jira}: HTTP ${res.status} ${body.slice(0, 300)}`);
  const id = JSON.parse(body).id;
  posted[jira] = id;
  fs.writeFileSync(postedFile, JSON.stringify(posted, null, 2));
  console.log(`${jira}: comment ${id} ${existing ? "updated" : "posted"} ${baseUrl}/browse/${jira}`);
}
if (!post && !update) console.log("\nDry run. Add --post to add these comments, or --update to edit the ones posted earlier.");
