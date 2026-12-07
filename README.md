# SND CRM QA Agent

Playwright + Cucumber framework for functional regression of SND CRM (UI **and** API), with an
MCP server that turns it into an agent: it can inspect pages, fetch/generate page objects and
XPaths, self-heal broken locators, verify pages against requirement checklists, and pick which
scenarios to run from a persistent memory graph.

```
features/            Gherkin – ui/, api/, and isolation/ (cross-franchisee scenarios)
requirements/        Plain-text page checklists verified by the agent (*.req.md)
src/
  pages/             One folder per UI page (see "Page objects" below)
    BasePage.ts      Shared element access, widget and table helpers
    index.ts         Page registry used by the commonWorld and the MCP agent
    <page>/          <page>.locators.ts (element definitions) + <Name>Page.ts (caller functions)
    shared/          Element specs reused by several pages (client contact/address block)
  steps/             Step definitions (thin – delegate to pages / api / builder)
  support/
    commonWorld.ts   The commonWorld: browser, constructs all page objects, API clients, payload
                     builder, utils, constants, memory graph and scenario data in one place
    constants.ts     Timeouts, routes, UI messages, selectors and business rules – re-exported by
                     commonWorld.ts and available in steps as `this.constants`
    payloadBuilder.ts  Builders for service area / team member / client / job (UI + API)
    isolation.ts       Staging guard, tenant role labels and geometry assertions
    utils.ts         Unique names & phones, UI date/time formats, retry, money helpers
    hooks.ts         Browser lifecycle, screenshots/traces, memory recording, API cleanup
  api/               ApiClient (REST + schema-driven GraphQL) and SndApi domain calls
  core/              SmartLocator (self-healing), MemoryGraph, UiIntegrity, baselines,
                     NetworkRecorder
  agent/             PageInspector (harvest/generate/diff) and RequirementVerifier
  mcp/server.ts      MCP server exposing all of the above as tools
baselines/<env>/     Text signatures and logo images used for change detection
memory/graph.json    The agent's memory (generated)
```

## Setup

```bash
nvm use                   # Node version from .nvmrc
npm install
npx playwright install chromium
cp .env.example .env      # fill in credentials, TEST_TECHNICIAN
```

`TEST_TECHNICIAN` must be an **active** team member who can be assigned to jobs (email or
name). Scenarios temporarily add the test service area / job type / capacity to that user and
restore the original settings afterwards.

Cross-franchisee scenarios are staging-only. Configure `ISOLATION_TENANT_A_ID/NAME/ROLE` and
`ISOLATION_TENANT_B_ID/NAME/ROLE` in `.env` for one shared user who has different roles in A and B.
The suite also requires that `DISPATCH_EMAIL` and `MANAGER_EMAIL` identify that same user.
Isolation tests stop before making changes unless both configured URLs exactly match the staging
origins in `.env.example`.

## Running

| Command | What |
|---|---|
| `npm run test:smoke` | Fast health check (login, service area, client, job create, auth API) |
| `npm run test:regression` | Full functional regression (UI + API) |
| `npm run test:ui` / `npm run test:api` | One layer only |
| `npm run test:integrity` | UI integrity sweep (inputs, buttons, logo, copy changes) |
| `npm run baseline:update` | Re-record text/logo baselines after an intended UI change |
| `npm run test:headed` | Watch the browser |
| `npx cucumber-js --tags "@job and not @wip"` | Any tag expression |
| `npx cucumber-js --tags "@isolation and not @single-tenant-user"` | Staging-only cross-franchisee isolation suite (see `requirements/cross-franchisee-isolation.test-plan.md`) |

Reports: `reports/cucumber-report.html`, traces for failures in `reports/traces/`
(`npx playwright show-trace <zip>`), visual diffs in `reports/visual/`, healed locators in
`reports/healing-report.*.json`.

Environment switches (`.env`): `HEADLESS`, `SLOW_MO`, `SELF_HEAL`, `HEAL_THRESHOLD`,
`UPDATE_BASELINE`, `CLEANUP`, `PARALLEL`, `RETRY` (retries `@flaky` only), `VIDEO=true`.

### Login rate limit

`/api/auth/login` allows **10 logins per window** (HTTP 429 + `Retry-After`). The framework
caches the browser session (`.auth/<role>.storage.json`) and API token
(`.auth/<role>.session.json`) for `AUTH_CACHE_MINUTES` (default 50) and opens the dashboard
directly, so a full run needs one login per role. The API client waits out `Retry-After`
automatically; a UI login that hits the limit fails with an explicit message.

## How it fits together

### Page objects (POJO style)

Each page has its own folder under `src/pages/`: the locators file holds the element definitions,
the page class holds the caller functions that steps use.

```ts
// src/pages/clientForm/clientForm.locators.ts
export const clientFormLocators = elements({
  phoneInput: { kind: 'input', css: 'main input[name=phone]', placeholder: /^Phone( Number)?$/, required: true },
  saveButton: { kind: 'button', role: { role: 'button', name: 'Save Client' }, expectedText: 'Save Client' },
});

// src/pages/clientForm/ClientFormPage.ts
export class ClientFormPage extends BasePage {
  readonly name = 'ClientForm';
  readonly route = '/clients/new-clients';
  readonly el = clientFormLocators;
  async save() { await this.click(this.el.saveButton); }
}
```

To add a page: create the folder with both files, register the class in `src/pages/index.ts`
(the commonWorld then constructs it as `this.pages.<key>`), and put any new constants in
`src/support/constants.ts`.

Each element lists several independent strategies (role, label, placeholder, css, xpath, text).
`expectedText`, `required` and `kind` drive the integrity checks automatically.

### Self-healing locators (`core/smartLocator.ts`)

1. Try the strategy that worked last time (from memory), then the declared ones.
2. Then the last healed XPath.
3. Then **fingerprint healing**: every successful lookup stores a fingerprint (tag, id, name,
   placeholder, aria, label, text, classes, position). When all strategies break, visible
   candidates are scored against it and the best match above `HEAL_THRESHOLD` is used.
4. The heal is attached to the Cucumber report, written to `reports/healing-report.*.json` and
   the memory graph – update the page object with the suggested XPath/CSS.

The API side heals too: GraphQL selection sets are generated from the live schema, and fields the
server can't resolve are dropped per operation and reported as contract violations.

### UI integrity (`core/uiIntegrity.ts`)

| Element | Checks |
|---|---|
| input | visible, enabled, editable, **fill-and-restore probe** (keeps typed value), required marker |
| button / link / tab | visible, enabled, accessible name, **trial click** (not covered by overlays), href |
| logo / image | loaded (`naturalWidth`), src/alt vs baseline, **pixel diff** vs baseline PNG |
| page copy | headings, labels, buttons, nav links, placeholders, images vs recorded text signature |

### Memory graph (`core/memoryGraph.ts`)

Nodes: features, scenarios, pages, elements, locators, API operations, created data, requirements.
Edges: `USES`, `CALLS`, `HEALED_TO`, `FAILED_AT`, `CREATED`, `VERIFIED`…

It answers:
* **impact** – which scenarios touch a changed page/element → run only those
* **risk** – which scenarios failed or needed healing recently → run them first
* **brittleness** – which elements keep healing/failing → fix their locators

`npm run memory:report` prints all three.

### Requirement checklists (`requirements/*.req.md`)

```md
# Requirement: Create client – mobile number mandatory
route: /clients/new-clients
## Must have
- heading "Add New Client"
- input "Phone Number" required editable
- button "Save Client" enabled
## Must not have
- text "Something went wrong"
```

Used by the step `Then the page should satisfy requirement "client-form"`, the MCP tool
`verify_requirement` (also accepts inline text, so you can paste a new requirement), and
`npm run agent:inspect -- requirement client-form`. Every found element is reported with XPath/CSS.

## MCP agent

`.mcp.json` registers two servers for Claude Code (or any MCP client):

* `sndcrm-qa` – this framework (`npx tsx src/mcp/server.ts`)
* `playwright` – Microsoft's Playwright MCP for free-form browsing

| Tool | Purpose |
|---|---|
| `open_app`, `navigate`, `browser_action`, `screenshot`, `close_app` | Drive the app (cached login) |
| `list_page_objects`, `get_page_object` | Registered POMs with learned XPaths and heal stats |
| `inspect_page` | Harvest every element with kind, label, XPath, CSS |
| `generate_page_object` | Emit a new POM class from the live page |
| `diff_page_object` | Broken locators (+ healed suggestion), changed copy, unmapped elements |
| `heal_locator` | Heal one element on demand |
| `check_ui_integrity` | Run the integrity engine on a page |
| `verify_requirement` | Verify a page against a checklist file or pasted text |
| `network_log` | GraphQL/REST calls made by the UI, with errors |
| `api_operation`, `api_schema` | Any GraphQL query/mutation by name; describe types |
| `memory_query` | stats / impacted / risk / unstable / node / find |
| `run_tests` | Run by profile, tags, names, or **impacted ids** from memory |
| `triage_last_run` | Failures, healed locators and unstable elements from the last run |

Typical agent loop for a release: `diff_page_object` on each page → `run_tests` with
`impactedIds` for pages that changed → `triage_last_run` → update page objects from heal
suggestions → `verify_requirement` for new requirements.

CLI equivalents without an MCP client:

```bash
npm run agent:inspect -- diff jobForm
npm run agent:inspect -- generate /schedule SchedulePage
npm run agent:inspect -- requirement job-form
npm run agent:inspect -- inspect /clients
```

## Covered flows

| Feature | Flow |
|---|---|
| `ui/01_login` | Login, logo, page integrity, password reveal, wrong password, empty / malformed form validation, forgot-password link |
| `ui/02_service_area` | Name, zip search, timezone auto-set to Los Angeles & locked, colour, draw polygon, extract zips, remove a zip, save, verify in list + API; find by name; disable from the list; empty form rejected |
| `ui/03_team_member` | Invite User / Subcontractor; technician gets service area, job type, daily capacity → offered in job form with "(N left)"; details locked until a valid e-mail; invitations tab |
| `ui/04_client` | Create from Clients and from "Create new"; address auto-fills city/region/country; mobile mandatory; mobile unique; find by name; global search by mobile |
| `ui/05_job_lifecycle` | New client on job form, job type/source/description, **2-hour default window**, schedule, service area, assign tech, unique job #, review, status-by-status to Done → gone from Jobs, present in reports; find by job number; empty form rejected |
| `ui/06_timesheets` | Columns, **Cost = Duration × Rate**, rates tab (commission formula scenario is `@wip`) |
| `ui/07_masking` | Active masked number; Messaging/Calls never show technician personal numbers |
| `ui/08_schedule` | Future job appears on schedule with its time window |
| `ui/09_ui_integrity` | Integrity sweep across main pages |
| `ui/10_navigation` | Every sidebar entry opens its page; "Create new" → job form |
| `ui/11_lists` | Table columns, empty state for unmatched search, jobs status filters, paging |
| `api/*` | Auth, permissions, GraphQL contract drift, non-null violations, list shapes, service area / client / job lifecycle |

## Test data

Everything created is prefixed `QA-AUTO` and removed in the `After` hook through the API when
`CLEANUP=true`. Service-area delete in this app is a soft delete (the area stays, `isActive=false`).
Invited members receive an invite e-mail at `INVITE_EMAIL_DOMAIN` (default `example.com`).
