# Cross-franchisee data isolation test plan

**Environment:** staging only  
**Execution status:** identified from the ticket and staging UI; cases have not been run  
**Purpose:** verify that franchisee A and B cannot see, change, or receive each other's data.

## Test setup

1. Use two dedicated staging franchisees, A and B. Do not use production data or real client data.
2. Seed each franchisee with distinct, synthetic, searchable marker data: clients, jobs, invoices,
   payments, phone numbers, WhatsApp channels, department routing, messages, files, and reportable
   revenue/profit/commission entries. Include a record of each type that can safely be modified or
   deleted during negative API tests.
3. Create isolated users for Super Admin, Franchisee Admin, Manager, Dispatch, Subcontractor, and
   Member. Create one shared login with different roles in A and B. Record its expected role and
   permissions for each selected franchisee.
4. Record the A/B franchisee IDs, user IDs, record IDs, and unique marker values in the test run
   evidence. Keep browser sessions isolated between users.
5. Run every tenant-isolation case twice: **A user against B-owned data**, then **B user against
   A-owned data**. Repeat role-specific cases for each role named in the case. Verify the record
   remains unchanged after denied mutation attempts.
6. Treat `403/404` or an equivalent explicit no-access/not-found state as acceptable. A successful
   response, partial record, data-bearing error, stale screen contents, or side effect is a failure.

## Cases

| ID | Area / subtask | Test case and pass condition |
|---|---|---|
| SET-01 | Test data | Confirm A/B fixtures and role assignments are distinct and usable; all data is synthetic and staging-only. |
| UI-01 | Jobs, Clients | Open each list as A and B. Rows, counts, pagination, sorting, and detail links contain only the selected franchisee's records. |
| UI-02 | Search and filters | Search for the other franchisee's unique client/job markers and inspect autocomplete, filter dropdowns, saved filters, and empty states. No foreign names, IDs, or counts appear. |
| UI-03 | Global search | Search foreign client, job, invoice, and phone markers through global search. No foreign result, preview, or navigable URL appears. |
| UI-04 | Exports | Export each supported list/report and inspect the downloaded contents, filenames, and metadata. No foreign record or aggregate appears. |
| LINK-01 | Direct links | Paste a foreign client, job, invoice, and payment URL into the opposite tenant's signed-in session. Each returns not found/no access without rendering identifying fields. |
| API-01 | API reads | Replay the relevant read/list/search requests with a foreign record ID and, separately, a tampered franchisee ID. Responses contain no foreign data. |
| API-02 | API writes | Attempt update and delete against disposable foreign-owned client/job/invoice/payment fixtures, including changing the submitted franchisee ID. Requests are denied and B/A fixture values remain unchanged. |
| CTX-01 | Franchisee switching | With the shared login, switch A → B → A. Each selection uses that franchisee's role; list results, detail state, search, dashboard totals, and cached client-side data refresh with no previous-tenant residue. |
| CTX-02 | Session isolation | Open two isolated sessions for the shared user in different franchises. Switching or signing out in one session does not expose or overwrite the other session's selected tenant or role. |
| RT-01 | Real-time | Change a job and create a message/call/notification in A. Only A subscribers receive the event and updated content; repeat from B. |
| RT-02 | Dashboard updates | Trigger a new job/message/call in one franchisee and verify dashboard widgets, badges, counts, and notification feeds update only for that franchisee. |
| CALL-01 | Calls | Place/receive a controlled test call using each franchisee-owned number. Call history, caller/client match, recording, and transcript are visible only to the owner tenant. |
| CALL-02 | Department routing | Route controlled inbound calls to a department in A and B. Only users and queues configured in the owning franchisee receive the call and its details. |
| MSG-01 | SMS and WhatsApp | Send and receive controlled SMS/WhatsApp messages through each franchisee's number/channel. Verify conversation list, contact association, delivery events, and replies stay within the owning tenant. |
| MSG-02 | DNC and blocked callers | Add a synthetic caller to A's Do Not Call list and blocked-caller rules. Verify A's behavior is enforced without changing B's lists or preventing B's independently configured communication. Reverse the setup. |
| FILE-01 | Files | Upload synthetic photos/documents to A and B records. As the other tenant, try UI links and copied direct/storage URLs for each file; no bytes, preview, filename, metadata, recording, or transcript is accessible. |
| REP-01 | Reports and totals | Compare dashboard, job, revenue, profit, and commission reports with seeded per-tenant control totals. Filters/date ranges/export must include only the selected tenant's records. |
| NOT-01 | Emails and notifications | Trigger test emails and in-app notifications for each tenant. Verify recipients, client associations, links, and notification history contain only the owning franchisee's users/clients. |
| SA-01 | Super Admin | Verify Super Admin can access the intended all-franchisee directory, aggregate dashboard, phone number inventory, notifications, audit log, and settings. Confirm tenant-only views/data are not inadvertently exposed in a tenant session. |
| SA-02 | Super Admin boundary | As each franchisee role, navigate directly to Super Admin routes and replay available requests. Access is denied and no platform-wide data or controls are returned. |
| RBAC-01 | Role permissions | For Franchisee Admin, Manager, Dispatch, Subcontractor, and Member, verify each page, list, detail, action, and API operation matches the role's intended permissions inside its own tenant. |
| RBAC-02 | Price Book | As Dispatch, verify Price Book is view-only and edits are blocked in UI and API. Repeat relevant role checks for other roles against the documented permission matrix. |
| RBAC-03 | Shared-user roles | Select A and B with the shared login and verify the distinct role, navigation, actions, and API permissions assigned for each franchisee; a role from one tenant never carries into the other. |
| CFG-01 | Settings and channels | Verify service areas, team members, phone assignment, WhatsApp configuration, and other tenant settings are isolated in lists, selectors, forms, and API writes. |
| AUD-01 | Evidence and bugs | For each failure, capture a redacted screenshot and request/URL evidence, record direction, franchisee, role/user, record marker, and steps, then create a separate linked Bug. Report any confirmed data leak to the team immediately. |
| RET-01 | Retest | After each fix, rerun the failing case in both directions and relevant roles; then rerun the related list/detail/API and totals checks. Record final pass/fail and open bugs. |

## Automation coverage

Automated cases live in `features/isolation/` and run on staging with
`npx cucumber-js --tags "@isolation and not @single-tenant-user"`. Each API case runs as the shared user
(Dispatcher in A, Manager in B) and as the franchisee admin, in both directions. Rows tagged
`@single-tenant-user` run only when `ISOLATION_A_ONLY_*` / `ISOLATION_B_ONLY_*` users are configured.
These are the strict outsider checks.

| Case | Feature file | What is automated |
|---|---|---|
| UI-01 | `02_shared_number_jobs`, `10_franchisee_switching` | Client/job lists show only the selected franchisee's markers |
| UI-02, UI-03 | `10_franchisee_switching`, `04_api_tampered_franchisee` | List search and global search (UI and `globalSearch` API) for the other franchisee's marker |
| LINK-01 | `11_direct_links` | Other franchisee's job by number under own URL, and its full job link while own franchisee is selected |
| API-01 | `03_api_reads_by_id`, `04_api_tampered_franchisee` | 14 reads by foreign ID; 15 list/report/total queries with a tampered `franchiseeId` |
| API-02 | `05_api_writes` | Update/note/delete attempts (including a submitted foreign `franchiseeId`), then owner-side unchanged check |
| CTX-01, RBAC-03 | `10_franchisee_switching`, `02_shared_number_jobs` | No previous-franchisee data on screen, in lists or global search after switching; role label per franchisee |
| CTX-02 | `10_franchisee_switching` | A second session switching franchisee does not change the first session |
| RT-01, RT-02 (signals) | `06_totals_and_change_signals` | `jobsLastChangedAt` and dashboard totals do not move for the quiet franchisee |
| REP-01 | `06_totals_and_change_signals`, `04_api_tampered_franchisee` | Job status summary, client stats, job totals, invoice stats per franchisee |
| MSG-02 | `07_caller_lists` | Do Not Call and blocked lists, and outbound-call checks, stay in the owning franchisee |
| SA-01, SA-02 | `08_super_admin_boundary` | Franchisee users denied platform operations; Super Admin sees both franchisees |
| RBAC-02 | `09_role_permissions` | Dispatcher can list but not edit the Price Book (API) |
| CFG-01 (part) | `01_service_area_boundaries`, `03_api_reads_by_id` | Service areas per franchisee for the same ZIP; service area by foreign ID |

Still manual, because they need real phones/channels, inboxes, socket inspection or role logins
not yet in `.env`: CALL-01, CALL-02, MSG-01 (live SMS/WhatsApp delivery), FILE-01 (uploaded
file and storage URLs), NOT-01 (emails), RT-01/RT-02 live socket events, UI-04 export file
contents, RBAC-01 for Subcontractor and Member, and AUD-01/RET-01 (process).

## Suggested ticket subtasks

1. Prepare staging franchisees, synthetic fixtures, and role matrix.
2. Test CRM screens, search, direct links, API access, and franchisee switching.
3. Test billing, exports, dashboard totals, revenue, profit, and commissions.
4. Test phone calls, department routing, SMS, WhatsApp, DNC, and blocked callers.
5. Test file access, real-time events, emails, and notifications.
6. Test Super Admin boundaries, tenant settings, role permissions, bug reporting, and retests.

## Run record

| Direction | Cases run | Passed | Failed | Blocked | Open bug IDs |
|---|---:|---:|---:|---:|---|
| A against B | Not run | — | — | — | — |
| B against A | Not run | — | — | — | — |

No bugs are recorded by this plan; this is not a test execution report.
