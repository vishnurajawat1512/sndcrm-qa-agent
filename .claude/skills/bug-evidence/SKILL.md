---
name: bug-evidence
description: Collect reproduction evidence for an SND CRM bug before it is filed in Jira - a screen recording of the failing scenario, a screenshot after every step, the failing step's full-page screenshot and the backend errors - and put it into the bug JSON used by the jira-bugs skill. Use whenever bugs are being prepared, logged or filed, or when the user asks for recordings, videos or screenshots of a bug.
---

# Bug evidence: recording + screenshots + description

Every bug filed with the `jira-bugs` skill should carry a screen recording and screenshots, so a
developer can watch the reproduction instead of reading it. The framework records them itself;
this skill says how to produce them and wire them into the bug JSON.

## How the framework records

`src/support/evidence.ts` (used by `src/support/hooks.ts`) records every UI scenario:

| `EVIDENCE` | Keeps a bundle for |
|---|---|
| `failed` (default) | failed scenarios only |
| `all` | every UI scenario (use when re-running a bug for Jira, or for a bug that is a *pass* of a wrong behaviour) |
| `off` | nothing (no video) |

A bundle is `reports/evidence/<feature>__<scenario>_L<line>/`:

- `recording.webm` - the whole scenario at 1440x900, from page load to the failure
- `step-01-….png`, `step-02-….png`, … - viewport after every step; the failing step is
  `step-NN-FAILED-….png` and full page
- `evidence.json` - feature, scenario, steps with status and URL, the error, backend (GraphQL/HTTP)
  errors seen during the scenario, role and site

API-only scenarios (`@api` without `@ui`) have no browser, so no bundle: for API bugs attach the
request/response (from the Cucumber report or a saved `.json`) and, if the bug is visible in the
UI, reproduce it with a UI scenario to get the recording.

## Steps

1. **Re-run the scenario that shows the bug, alone, with evidence for every outcome**:
   ```sh
   EVIDENCE=all npx cucumber-js features/ui/<file>.feature:<line>
   ```
   (`HEADLESS=false` too if the user wants to watch.) Reproducing it again is required anyway:
   a bug must reproduce before it is filed.
2. **Check the bundle**: open `evidence.json`; make sure the failing step and error are the bug
   (not a flaky locator or a test-data problem). Look at the FAILED screenshot (Read the png). If
   the recording is missing or empty, the context was replaced mid-scenario; re-run.
3. **Pick the evidence** for the bug JSON's `evidence` array - either the bundle folder (attaches
   the recording and all step screenshots) or chosen files (recording + the 2-3 screenshots that
   show the problem). Prefer chosen files when a scenario has many steps. Keep the total under
   ~20 MB; Jira's attachment limit is per file but large uploads are slow.
4. **Write the description from the run, not from memory**: `steps` are the user-visible actions
   (from `evidence.json` steps, rewritten as plain UI actions with real values: job #, client
   name, technician, dates), `actual` quotes the real message/value seen, `expected` cites the
   ticket (e.g. SCRUM-287). Add the exact time window from `startedAt`/`finishedAt` to `notes`
   so devs can find the server logs, plus any `backendErrors` (operation name + message).
5. Mention in `notes` that the recording is attached and at which point the problem shows
   (e.g. "recording 0:42 - the dialog opens with no reason field").
6. Hand over to `jira-bugs`: dry run, show the user, create only when they approve.

## Bugs found by hand or by an API probe

Reproduce them with a scenario if one exists (or add a small one under `features/ui/`) so the
recording comes from the framework. When that isn't possible, record a one-off with Playwright:

```ts
const context = await browser.newContext({ storageState: '.auth/admin.json', recordVideo: { dir: 'reports/evidence/<bug-id>', size: { width: 1440, height: 900 } } });
// … steps, page.screenshot({ path: 'reports/evidence/<bug-id>/step-01-….png' }) …
await context.close(); // the .webm is written on close
```

## Rules

- Never put secrets, tokens, OTP codes or full personal phone numbers on screen in a recording
  that will be attached; mask or skip those steps.
- `reports/` is gitignored; evidence is never committed.
- Jira rules from the `jira-bugs` skill apply (never delete anything in Jira; file only when the
  user asks).
