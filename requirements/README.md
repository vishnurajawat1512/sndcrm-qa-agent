# Requirement checklists

Each `*.req.md` file describes what a page must (and must not) show. They are verified by
`Then the page should satisfy requirement "<name>"`, by the MCP tool `verify_requirement`, and by
`npm run agent:inspect -- requirement <name>`. Results include the XPath/CSS of every element found.

The manual [cross-franchisee data isolation test plan](./cross-franchisee-isolation.test-plan.md) is a
staging-only suite; it is not a DOM requirement checklist.
The automated staging subset lives in `../features/isolation/` and runs with `npx cucumber-js --tags "@isolation"`.

Syntax – one item per line: `- <kind> "<text>" [flags]`

| kind | matched by |
|------|-----------|
| heading, button, link, tab, switch | ARIA role + accessible name |
| input | label, placeholder, or the input following a label |
| combobox | role combobox, placeholder or label |
| image / logo | img alt / aria name, or brand heading |
| column | table column header |
| text | visible text |

Flags: `required` (marked with * or required attr), `enabled`, `disabled`, `editable`, `checked`.
Items under `## Must not have` fail when present.
