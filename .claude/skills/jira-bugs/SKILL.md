---
name: jira-bugs
description: Read Jira tickets and file the bugs found during SND CRM testing as Jira issues (project SCRUM) - with steps, expected/actual, priority, labels, screenshots/recordings and links to the QA ticket. Use when asked to fetch a ticket's details, or to log, create or file bugs in Jira.
---

# Jira: read tickets and file bugs

Jira is the site in `JIRA_BASE_URL` (`.env`), project `SCRUM`. Access is an Atlassian API token
in `.env` (`JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_BASE_URL`). Passkeys can't be used by
automation; if the token is missing or rejected (HTTP 401), ask the user for a new one from
https://id.atlassian.com/manage-profile/security/api-tokens.

## Rules (always)

- **Never delete anything in Jira** - no issue, comment, attachment or issue link, by any means
  (script, REST call, curl, browser), not even an issue created by mistake or a duplicate. Tell the
  user and let them delete it. `scripts/jira-create-bugs.mjs` refuses DELETE requests; don't work
  around it. Allowed: reading, creating issues, attaching files, adding links, and - only when
  asked - comments or field edits.
- File bugs only when the user asks. Show the dry run first unless they already said which bugs to
  file. A bug must reproduce; if a retest fails, say so and let the user decide.
- The token lives in `.env` (gitignored) only. `.env.example` is tracked by git: keep its `JIRA_*`
  values blank, and if a secret lands there, move it to `.env` and tell the user.
- Never print the token or put it in reports, commits or chat.

## Read a ticket

```sh
node --input-type=module -e '
import "dotenv/config";
const auth = "Basic " + Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString("base64");
const r = await (await fetch(`${process.env.JIRA_BASE_URL}/rest/api/3/issue/SCRUM-435?expand=renderedFields`,
  { headers: { authorization: auth, accept: "application/json" } })).json();
console.log(r.fields.summary, "|", r.fields.status.name);
console.log((r.renderedFields.description || "").replace(/<[^>]+>/g, " "));'
```

Search with JQL: `POST /rest/api/3/search/jql` with `{ "jql": "project = SCRUM AND summary ~ \"...\"", "fields": ["summary"] }`.

## File bugs

1. Write the bugs into a JSON file (format: `.claude/skills/jira-bugs/bugs-example.json`): top-level
   `project`, `labels`, `environment` (site, franchisee, user, how found); per bug `id`, `summary`
   (prefixed with the area, e.g. `[Super Admin]`), `priority` (High/Medium/Low), `links` (related
   tickets), `steps`, `expected`, `actual`, `notes`, `evidence` (paths to screenshots and screen
   recordings - .png, .webm, .mp4 - collected from the test run, or a `reports/evidence/<scenario>/`
   bundle folder). Collect the evidence with the `bug-evidence` skill first: every bug gets a screen
   recording and screenshots.
2. Find the QA ticket to link every bug to (JQL search by summary).
3. Dry run and show the user: `node scripts/jira-create-bugs.mjs <bugs.json>`
4. Create: `node scripts/jira-create-bugs.mjs <bugs.json> --create --link SCRUM-<qa ticket>`
   (`--only id,id` for a subset). It sets the Bug type, priority and labels, attaches the evidence,
   adds "Relates" links, and skips summaries that already exist, so reruns don't duplicate.
5. Read the issues back (type, priority, labels, attachments, links) and give the user the keys
   and URLs.

## Bug text is product-facing too

Bug descriptions follow the same rule as comments below: Environment reads "SND CRM staging.
Franchisees: … Users: … Found on <dates>." (no URLs, no tool names); notes say "Reproduced on
<date> at <time> UTC." without automated scenario names or feature file paths. To fix issues already
filed: `node scripts/jira-create-bugs.mjs <bugs.json> --create --repair --update-description --link <QA ticket>`
(existing issues are updated, never recreated or deleted).

## Test-result comments on QA tickets

`node scripts/jira-comment-results.mjs` (dry run) → `--post` to add, `--update` to edit the comments
it posted earlier (ids in `reports/jira-comments.json`). Content comes from `reports/qa-results.json`
(scripts/qaReport.ts) and the summaries / pending items in `reports/qa-findings.json`.

Comments are product-facing. Never include:
- tooling or how the run was done (Playwright, Cucumber, "automated suite", staging URLs, env vars,
  tags such as @otp, OTP_MODE, WA_TEST_NUMBER, HEADLESS);
- local paths or report links (e.g. "reports/qa-report.html in the sndcrm-qa-agent repository");
- what the tester needs ("need a person on a phone", "needs a test phone", "needs a manual look").

Pending items just name what is untested ("Live call flows: inbound ringing, voicemail and outbound
caller ID"); product questions read "(expected behaviour to be confirmed)".

