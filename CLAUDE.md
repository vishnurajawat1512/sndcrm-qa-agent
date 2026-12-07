# sndcrm-qa-agent

Playwright + Cucumber framework for SND CRM regression (UI + API). Setup and commands are in
`README.md`.

For reading Jira tickets or filing bugs in Jira, use the `jira-bugs` skill
(`.claude/skills/jira-bugs/SKILL.md`). Before filing, collect each bug's screen recording and
screenshots with the `bug-evidence` skill (`.claude/skills/bug-evidence/SKILL.md`).

## Rules

- Never delete anything in Jira (issues, comments, attachments, links), by any means, even issues
  created by mistake; ask the user to do it. File bugs only when asked (`scripts/jira-create-bugs.mjs`).
- Secrets go in `.env` only; `.env.example` is tracked by git and keeps blank values.
