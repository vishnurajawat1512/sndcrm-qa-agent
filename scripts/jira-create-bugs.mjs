// Creates the bugs in a JSON file (see docs/crm/jira-bugs.json) as Jira issues, attaches their
// screenshots and links them to related tickets. Prints the payloads only, unless --create is given.
//   node scripts/jira-create-bugs.mjs docs/crm/jira-bugs.json [--create] [--only id,id] [--link SCRUM-123]
// Needs JIRA_EMAIL and JIRA_API_TOKEN (an Atlassian API token) in .env; and JIRA_BASE_URL (your Jira site).
// A bug whose summary already exists in the project is skipped, so reruns don't duplicate issues.
import fs from "node:fs";
import path from "node:path";
import "dotenv/config";

const [file] = process.argv.slice(2).filter((arg) => !arg.startsWith("--") && arg.endsWith(".json"));
const option = (flag) => {
  const index = process.argv.indexOf(flag);
  return index > 0 ? process.argv[index + 1] : undefined;
};
const create = process.argv.includes("--create");
const repair = process.argv.includes("--repair");
const updateDescription = process.argv.includes("--update-description");
const only = option("--only")?.split(",");
const extraLinks = option("--link")?.split(",") ?? [];
const config = JSON.parse(fs.readFileSync(file, "utf8"));
const baseUrl = process.env.JIRA_BASE_URL;
const auth = `Basic ${Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString("base64")}`;

// Jira issues, comments, attachments and links are never deleted from automation; the user does that.
async function jira(method, route, body, headers = {}) {
  if (method.toUpperCase() === "DELETE") {
    throw new Error(`Refusing ${method} ${route}: deleting anything in Jira is not allowed from automation.`);
  }
  const send = () => fetch(`${baseUrl}${route}`, {
    method,
    headers: { authorization: auth, accept: "application/json", ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...headers },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined
  });
  // Retry only when the connection was never made (the request did not reach Jira), so nothing is duplicated.
  let response;
  for (let attempt = 1; ; attempt++) {
    try {
      response = await send();
      break;
    } catch (error) {
      const code = error?.cause?.code ?? "";
      if (attempt >= 5 || !/UND_ERR_CONNECT_TIMEOUT|ENOTFOUND|ECONNREFUSED|EAI_AGAIN/.test(code)) throw error;
      console.log(`  network (${code}), retrying in ${attempt * 10}s`);
      await new Promise((r) => setTimeout(r, attempt * 10_000));
    }
  }
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${route} -> HTTP ${response.status}: ${text.slice(0, 400)}`);
  }
  return text ? JSON.parse(text) : {};
}

// Atlassian Document Format helpers.
const text = (value, marks) => ({ type: "text", text: value, ...(marks ? { marks } : {}) });
const paragraph = (...content) => ({ type: "paragraph", content });
const heading = (value) => ({ type: "heading", attrs: { level: 3 }, content: [text(value)] });
const orderedList = (items) => ({
  type: "orderedList",
  content: items.map((item) => ({ type: "listItem", content: [paragraph(text(item))] }))
});

function evidenceSection(items) {
  if (!items.length) return [];
  const videos = items.filter(isVideo).map((item) => path.basename(item));
  const shots = items.filter((item) => !isVideo(item) && /\.(png|jpe?g)$/i.test(item)).map((item) => path.basename(item));
  const data = items.filter((item) => /\.(json|txt)$/i.test(item)).map((item) => path.basename(item));
  return [
    heading("Evidence (attached)"),
    ...(videos.length ? [paragraph(text("Screen recording: ", [{ type: "strong" }]), text(`${videos.join(", ")} - open it from Attachments; see the notes for what this recording demonstrates.`))] : []),
    ...(shots.length ? [paragraph(text("Screenshots: ", [{ type: "strong" }]), text(`${shots.join(", ")}${shots.length > 1 ? " (numbered in step order)" : ""}.`))] : []),
    ...(data.length ? [paragraph(text("Request / response: ", [{ type: "strong" }]), text(`${data.join(", ")} (secrets masked).`))] : [])
  ];
}

function description(bug) {
  return {
    type: "doc",
    version: 1,
    content: [
      heading("Environment"),
      paragraph(text(config.environment)),
      heading("Steps to reproduce"),
      orderedList(bug.steps),
      heading("Expected result"),
      paragraph(text(bug.expected)),
      heading("Actual result"),
      paragraph(text(bug.actual)),
      ...(bug.notes ? [heading("Notes"), paragraph(text(bug.notes))] : []),
      ...evidenceSection(bug.evidence)
    ]
  };
}

// An evidence entry may be a file or a bundle folder from reports/evidence/<scenario>/ (written by
// src/support/evidence.ts): a folder expands to its screen recording and step screenshots.
const isVideo = (item) => /\.(webm|mp4|mov)$/i.test(item);
function expandEvidence(items = []) {
  return items.flatMap((item) => {
    if (!fs.existsSync(item)) {
      if (create) throw new Error(`Evidence not found: ${item}`);
      console.warn(`warning: evidence not found: ${item}`);
      return [];
    }
    if (!fs.statSync(item).isDirectory()) return [item];
    const files = fs.readdirSync(item).sort().filter((name) => /\.(png|jpe?g|webm|mp4)$/i.test(name) || name === "api-evidence.txt");
    return files.map((name) => path.join(item, name));
  });
}
for (const bug of config.bugs) bug.evidence = expandEvidence(bug.evidence);

// Keys of created (or already existing) issues, by bug id, for later comments and reports.
const createdFile = "reports/jira-created.json";
const createdKeys = fs.existsSync(createdFile) ? JSON.parse(fs.readFileSync(createdFile, "utf8")) : {};
const remember = (id, key) => {
  createdKeys[id] = key;
  fs.mkdirSync(path.dirname(createdFile), { recursive: true });
  fs.writeFileSync(createdFile, JSON.stringify(createdKeys, null, 2));
};

const bugs = config.bugs.filter((bug) => !only || only.includes(bug.id));
if (!create) {
  for (const bug of bugs) {
    console.log(`--- ${bug.id}${bug.pendingRepro ? " (not reproducible on retest)" : ""}\n${bug.summary}\npriority ${bug.priority}; links ${[...bug.links, ...extraLinks].join(", ") || "none"}; evidence ${bug.evidence.join(", ") || "none"}`);
  }
  console.log("\nDry run. Add --create to create these issues.");
  process.exit(0);
}
if (!process.env.JIRA_EMAIL || !process.env.JIRA_API_TOKEN) {
  throw new Error("Set JIRA_EMAIL and JIRA_API_TOKEN in .env (create a token at https://id.atlassian.com/manage-profile/security/api-tokens).");
}

const issueTypes = (await jira("GET", `/rest/api/3/issue/createmeta/${config.project}/issuetypes`)).issueTypes ?? [];
const bugType = issueTypes.find((type) => type.name === "Bug") ?? issueTypes.find((type) => !type.subtask);
console.log(`Issue type: ${bugType.name}`);

for (const bug of bugs) {
  const jql = `project = ${config.project} AND summary ~ "\\"${bug.summary.replace(/[[\]"]/g, " ").trim()}\\""`;
  const existing = (await jira("POST", "/rest/api/3/search/jql", { jql, fields: ["summary"], maxResults: 5 })).issues ?? [];
  const match = existing.find((issue) => issue.fields.summary === bug.summary);
  if (match) {
    remember(bug.id, match.key);
    if (!repair) {
      console.log(`${bug.id}: already exists as ${match.key}, skipped.`);
      continue;
    }
    // Add whatever an interrupted run left out (attachments by file name, links by key). Nothing is removed.
    const issue = await jira("GET", `/rest/api/3/issue/${match.key}?fields=attachment,issuelinks`);
    const have = new Set((issue.fields.attachment ?? []).map((a) => a.filename));
    const linked = new Set((issue.fields.issuelinks ?? []).map((l) => (l.outwardIssue ?? l.inwardIssue)?.key));
    const missingFiles = bug.evidence.filter((item) => !have.has(path.basename(item)));
    const missingLinks = [...bug.links, ...extraLinks].filter((key) => !linked.has(key));
    console.log(`${bug.id}: ${match.key} – ${missingFiles.length} attachment(s) and ${missingLinks.length} link(s) missing`);
    if (updateDescription) {
      await jira("PUT", `/rest/api/3/issue/${match.key}`, { fields: { description: description(bug) } });
      console.log(`  description updated`);
    }
    await attachAndLink(match.key, missingFiles, missingLinks);
    continue;
  }
  const fields = {
    project: { key: config.project },
    issuetype: { id: bugType.id },
    summary: bug.summary,
    description: description(bug),
    labels: config.labels,
    priority: { name: bug.priority }
  };
  let created;
  try {
    created = await jira("POST", "/rest/api/3/issue", { fields });
  } catch (error) {
    // Some projects don't show the priority field on their create screen.
    if (!String(error).includes("priority")) throw error;
    delete fields.priority;
    created = await jira("POST", "/rest/api/3/issue", { fields });
  }
  console.log(`${bug.id}: created ${created.key} ${baseUrl}/browse/${created.key}`);
  remember(bug.id, created.key);
  await attachAndLink(created.key, bug.evidence, [...bug.links, ...extraLinks]);
}

async function attachAndLink(key, files, links) {
  for (const item of files) {
    const form = new FormData();
    const type = { ".json": "application/json", ".txt": "text/plain", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webm": "video/webm", ".mp4": "video/mp4", ".mov": "video/quicktime" }[path.extname(item).toLowerCase()] ?? "application/octet-stream";
    form.append("file", new Blob([fs.readFileSync(item)], { type }), path.basename(item));
    await jira("POST", `/rest/api/3/issue/${key}/attachments`, form, { "X-Atlassian-Token": "no-check" });
    console.log(`  attached ${path.basename(item)}`);
  }
  for (const other of links) {
    await jira("POST", "/rest/api/3/issueLink", { type: { name: "Relates" }, inwardIssue: { key }, outwardIssue: { key: other } });
    console.log(`  linked to ${other}`);
  }
}
