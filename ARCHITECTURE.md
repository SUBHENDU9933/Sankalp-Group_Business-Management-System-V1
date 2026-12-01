# Sankalp Group Business Management System — Architecture Reference

Last audited: 2026-09-08 (commit `e2b8bf7`). This file is the source of truth for
"what exists and how it works" — read this before making changes, and update it
when architecture (not just features) changes.

**Gap flag (2026-12-01):** the repo has moved on to commit `f0283cd0` (2026-10-24) without
a re-audit — roughly 7 weeks / several features of drift, most notably an entire Google
Drive/Calendar/OAuth integration module (see §8.6) that existed by the time of this note
but had not been part of any prior audit pass. Don't assume this doc covers anything built
after `e2b8bf7` except what §8.6 explicitly documents.

## 1. Infrastructure

- **GitHub:** https://github.com/SUBHENDU9933/Sankalp-Group_Business-Management-System-V1 (public repo, main branch, auto-deploys to Vercel on push)
- **Live app:** app.sankalpinterior.com — Vercel project `prj_CreTRlmansfeLrhqBihBk72pWHWz`, team `team_M6PMW9LqAcXDgO7tVi0ZTADt`
- **Database:** Supabase project `tbfzxmbvzpszjldupycy` — Postgres + Auth + Storage + pg_cron + Realtime + `pg_net` (enabled 2026-09-26 for the incident in §8.5 — lets Postgres itself make outbound HTTP calls, e.g. to invoke an Edge Function for testing; not otherwise used by the app yet)
- **Stack:** React (CRA + craco) + Tailwind + shadcn/ui (Radix) + Supabase JS client + jsPDF/html2canvas (PDF export) + recharts (lazy-loaded, Reports only)
- **A second Supabase project exists for the marketing website** (sankalpinterior.com's own lead-capture form) — it webhooks INSERTs into this app's `sync-website-lead` Edge Function to auto-create leads here. Two separate Supabase projects, one data flow.

## 2. Access model — THIS IS THE MOST IMPORTANT SECTION

The app was hardened into a real three-role system after the initial build. **Every
new feature must account for all three roles**, both in the UI and in Postgres RLS —
the two layers are independent and both must agree, or one role silently sees
broken/empty pages.

### Roles
`profiles.role` enum: `admin`, `rm` (Relationship Manager / team lead), `re` (Relationship
Executive / individual contributor). Normalized via `normalizeRole()` in both
`frontend/src/utils/permissions.js` (client) and inline SQL (`lower(role) in (...)`,
also accepts legacy `manager`/`executive` spellings).

**Hierarchy:** an RM can have REs assigned under them via `rm_re_assignments`
(rm_id, re_id, assigned_by, is_active). An RM can see/manage everything their
REs can see, via `private.can_manage_re(re_id)`. Admin sees everything, always.

### Two independent enforcement layers (both required)
1. **Client-side UI gating** — `frontend/src/utils/permissions.js` exports a
   `MATRIX` of `{resource: [actions]}` per role (admin implicitly gets everything).
   Consumed via `usePermissions()` hook → `<PermissionGate resource action>` (hide/show
   UI elements) and `<PermissionRoute resource action>` (block whole routes, redirects to `/`).
   This ONLY controls what the UI shows — it is not security, just UX.
2. **Server-side RLS (the actual security boundary)** — every table has real Postgres
   RLS policies. Direct-ownership resources (leads, customers, projects, receipts,
   agreements, digital_approvals, estimates, expenses, vendor_bills, vendor_payments,
   project_documents) resolve access through `private.can_access_<resource>(id)`
   helper functions, which chain: is_admin() OR own row OR assigned-to-me OR
   (I'm an RM and this belongs to one of my REs) OR project/customer/lead
   inheritance. See section 4 for the exact functions.
   Some services (`vendorService.js`) ALSO do a client-side `assertPermission()`
   check before mutating, as defense in depth / better error messages — this is
   redundant with RLS by design, not a replacement for it.

### The vendors table is special-cased
`vendors` (the base table with GST/PAN/Aadhar/bank details) has RLS
`vendors_select: is_admin()` — **RM and RE cannot SELECT from `vendors` directly,
at all.** Instead there's a view `public.vendor_directory` (id, name, type, phone,
email, address, is_active, created_at, updated_at, created_by — NO financial/KYC
fields) that RM/RE query instead. `vendorService.js` branches on role: admin →
`vendors` table with full fields + signed URLs for docs; RM/RE → `vendor_directory`.
Vendor documents (`vendor-docs` storage bucket) are **private**, served via
`createSignedUrl()` with a 1-hour TTL, not public URLs.
**Lesson for future vendor-related work:** any new vendor-adjacent feature needs
to decide up front whether it needs full vendor KYC (admin-only) or just
name/type/phone (safe for RM/RE via vendor_directory), and wire both the RLS
and the service function accordingly — don't just query `vendors` and assume
it'll work for all roles.

### Permission matrix (from `utils/permissions.js`, current as of audit)
- **RM:** leads (view/create/edit/assign/send), customers (view/create/edit),
  estimates (view/create/edit/delete/send), projects (view/create/edit),
  receipts (view/create/edit), vendors (view only, via directory), vendor_bills
  (view/create/edit), vendor_payments (view/create/edit), expenses
  (view/create/edit), project_documents (view/create/edit), agreements
  (view/create/edit/send), digital_approvals (view/create/edit/send),
  notifications (view), reports (view).
- **RE:** same shape but narrower — no edit on projects/vendor_bills/
  vendor_payments/expenses/project_documents/receipts (create only past that),
  agreements/digital_approvals view-only, estimates same as RM (full CRUD+send).
- **Admin-only pages** (gated by `AdminOnly` wrapper in App.js, not the permission
  matrix): Team, Approvals, Agreement Templates, Audit Log, Trash.
- **Super-admin-only** (hardcoded to `info.subhendu@gmail.com`, both client
  `SuperAdminOnly` wrapper AND server-side in the RPC): `/admin-notify` broadcast tool.
- Reports hides profit/margin figures from RM and RE (`get_reports_data` RPC is
  hierarchy-aware and role-aware — it doesn't just filter client-side).

### Data ownership/visibility hierarchy (leads/customers as the canonical example)
A lead is visible to: admin, its creator, its `assigned_to` user, anyone in
`lead_assignees` (co-assignees), OR — if you're an RM — anyone whose lead is
assigned to one of your REs (direct or via their co-assignment). Customers,
projects, receipts, agreements, digital_approvals, estimates, expenses,
vendor_bills, vendor_payments, project_documents all inherit access through
their parent (project → customer → lead chain) using the same
`private.can_access_*` helper pattern. **When adding a new table that hangs off
project/customer/lead, follow this exact pattern** rather than inventing new
access logic — grep `private.can_access_project` for the template.

## 3. Full route map (`frontend/src/App.js`)

Public (no auth): `/verify/:uid` (receipt QR verification), `/approve/:token` +
`/approve-app/:token` (digital approval public response), `/sign/:token`
(agreement public signing).

`/login` — public-only (redirects away if already signed in).

Everything else requires a session (`ProtectedRoute`), most wrapped in
`PermissionRoute resource=X` (redirects to `/` if the role can't view that
resource), inside `DashboardLayout` (sidebar+header shell) except the two print
routes (`/receipts/:id/print`, `/agreements/:id/print`) which render standalone.

| Path | Page | Gate |
|---|---|---|
| `/` | DashboardPage | any session |
| `/profile` | ProfileSettingsPage | any session |
| `/leads` | LeadsPage | PermissionRoute leads |
| `/customers` | CustomersPage | PermissionRoute customers |
| `/estimates` | EstimatesPage | PermissionRoute estimates |
| `/receipts` | ReceiptsPage | PermissionRoute receipts |
| `/projects`, `/projects/:id` | ProjectsPage, ProjectDetailPage | PermissionRoute projects |
| `/vendors`, `/vendors/:id` | VendorsPage, VendorDetailPage | PermissionRoute vendors |
| `/digital-approvals` | DigitalApprovalsPage | PermissionRoute digital_approvals |
| `/agreements`, `/agreements/:id/edit`, `/agreements/new` | Agreements* | PermissionRoute agreements (edit/create need explicit action) |
| `/team` | TeamPage | AdminOnly |
| `/approvals` | ApprovalsPage | AdminOnly |
| `/agreement-templates` | AgreementTemplatesPage | AdminOnly |
| `/audit-log` | AuditLogPage | AdminOnly |
| `/admin-notify` | AdminNotifyPage | SuperAdminOnly (info.subhendu@gmail.com) |
| `/reports` | ReportsPage (lazy) | PermissionRoute reports |
| `/trash` | TrashPage | AdminOnly |

## 4. Database — tables (public schema, 2026-09-08)

Soft-delete convention: most tables have `deleted_at`/`deleted_by` instead of hard
delete; RLS SELECT policies generally filter `deleted_at IS NULL` (or the service
layer does); admin-only hard purge lives in Trash (`trashService.js`).

- **profiles** — id (= auth.users id), full_name, email, phone, role (enum), designation, signature_url, is_admin (bool, kept in sync with role='admin' via `sync_profile_admin_flag` trigger — check both when debugging admin access).
- **leads** — full pipeline record. `status` enum now has 10 values in the current UI flow (new, contacted, not_contacted, site_visit, floor_plan_site_info, estimate_to_be_created, estimate_given\*, need_followup, converted, lost) — \*note: `quotation_given`/`negotiation` still exist in the Postgres enum from the old flow (Postgres can't drop enum values in place) but are no longer used by the UI's `LEAD_STATUSES` source of truth in `utils/format.js`. assigned_to = primary owner; `lead_assignees` = co-assignees (many-to-many). delete_request/delete_requested_by/at = soft "request to delete" workflow for non-admins (admin approves via `/approvals`).
- **lead_assignees**, **customer_assignees** — co-assignment join tables.
- **rm_re_assignments** — rm_id, re_id, assigned_by, is_active. The org-chart table. Managed via TeamPage / `rmReService.js`. Admin-only to write.
- **customers** — converted leads. assigned_to for ownership, linked_lead_id back to source lead. Same delete_request workflow as leads.
- **projects** — customer_id, status enum (planning/in_progress/on_hold/completed/cancelled), total_value. `project_members` is an explicit ACL (independent of customer ownership) for giving specific users access to a specific project.
- **expenses** — project_id, category enum (labour/material/vendor/transport/misc), amount. **`mirror_vendor_payment_expense`** trigger auto-creates an expense row when a vendor_payment is inserted (category='vendor') — don't double-count if building project cost reports.
- **estimates** + **estimate_rooms/items/terms/notes/guides** (+ **estimate_presets_backups**) — the standalone estimator tool's data (`frontend/public/estimator.html`, static HTML, not part of the React router). Presets (rooms/items/terms/notes/guides) are global, admin-managed catalogs; `estimates` are the actual generated quotes tied to a lead.
- **receipts** — customer_id OR lead_id (nullable/either, check constraint), project_id optional, payment_purpose text, `receipt_no` auto-sequenced `SG-00001`, `receipt_uid` random 5-char for QR verification links, si_no. delete_request workflow like leads/customers (there's also `receipts_delete: is_admin()` for hard delete + separate request/cancel/admin-delete RPCs).
- **receipt_attachments** — files attached to a receipt.
- **vendors** — KYC-heavy vendor directory (GST/PAN/Aadhar/bank/UPI/docs). Admin-only SELECT on the base table — see §2.
- **vendor_directory** (view, not a table) — safe subset of `vendors` for RM/RE.
- **vendor_bills** *(added by Claude, 2026-08-29)* — what work was actually done and its value. vendor_id, project_id (nullable), title, description, amount, bill_date. One row per bill — either a single final bill (electrician-style) or many small recurring ones (weekly labor), same table either way.
- **vendor_payments** — money actually paid. `payment_type` ('advance'|'against_bill', default advance) + `bill_id` (nullable FK → vendor_bills, set null on bill delete) *(added by Claude alongside vendor_bills)* — tags every payment as either a floating advance or applied against a specific bill, which is the actual point of the feature (so "what was this ₹5,000 for" is answerable months later).
- **digital_approvals** — token-based public-response workflow (customer approves/rejects via a link, with photo/geo/IP capture), similar shape to agreements' signing flow.
- **agreements** + **agreement_templates** — full contract lifecycle: draft → sent for digital signature (token-based public link, `/sign/:token`) or marked signed-physical → signed (captures signature image, geo, IP, ID proof photos) → can be voided. Templates hold reusable clauses (jsonb) + payment schedule + category-specific specs.
- **project_documents** — general file attachments on a project (separate from agreements/approvals — see `ProjectAgreementsApprovalsPanel.jsx` "Necessary Documents" which only surfaces *signed* agreements + *approved* digital approvals, plus this general upload area).
- **notifications** — per-user, in-app bell (`NotificationBell.jsx`).
- **admin_broadcasts** — the scheduled/immediate popup announcement tool (superadmin-only), dispatched via pg_cron calling `dispatch_due_broadcasts()` on a schedule; `notification_ids` array tracks which `notifications` rows were fanned out so read/unread counts are real.
- **audit_log** — append-only, written by `audit_trigger_fn()` triggers attached to most tables (including `vendor_bills` — `trg_audit_vendor_bills`). Viewable at `/audit-log` (admin only).

## 5. Key RPC functions (Postgres, `public` schema, all SECURITY DEFINER unless noted)

- **Delete-request workflow** (leads/customers/receipts): `request_delete_lead`,
  `cancel_delete_lead`, `request_delete_customer`, `cancel_delete_customer`,
  `request_delete_receipt`, `cancel_delete_receipt`, `admin_delete_receipt`
  (admin's actual hard-delete trigger point), `notify_admins_delete_request`
  (fires a notification to admins when a non-admin requests one).
- **Public token-based flows:** `get_agreement_by_token`, `submit_agreement_signature`,
  `get_approval_by_token`, `get_approval_meta_by_token`, `submit_approval_response`,
  `verify_receipt` (powers `/verify/:uid`), `mark_agreement_expired_if_due`,
  `mark_approval_expired_if_due` (lazy-expire on read, not a cron).
- **Dashboards/reports:** `get_dashboard_data`, `get_reports_data` (both
  hierarchy-and-role-aware server-side, not just client-filtered — this is why
  RM/RE never see admin's profit numbers even if the client code had a bug).
- **Admin tools:** `admin_send_notification` (the broadcast tool's backend,
  restricted to info.subhendu@gmail.com), `dispatch_due_broadcasts` (pg_cron
  target), `run_reminder_slot` (lead follow-up reminders, pg_cron).
- **Org chart:** none needed beyond RLS on `rm_re_assignments` itself — writes go
  through the table directly, gated by `private.is_rm_re_admin()`.
- **Vendor bills:** none — `vendor_bills`/`vendor_payments` are plain CRUD through
  RLS + client `assertPermission()`, no RPC layer needed.
- **Misc:** `handle_new_user` (auth.users → profiles row on signup, trigger),
  `next_estimate_no`, `set_receipt_si_no`, `create_customer_on_lead_conversion`,
  `sync_lead_on_estimate`, `sync_lead_primary_assignee`, `sync_profile_admin_flag`,
  `mirror_vendor_payment_expense` (see §4), `is_admin`/`is_lead_assignee`/
  `is_project_creator`/`is_project_member` (lower-level helpers used inside the
  `private.can_access_*` functions).

## 5.5 Automatic side-effects (triggers) — business logic that isn't in the frontend

These fire regardless of which client (React app, direct SQL, another tool) makes
the change, so they're easy to forget about when reasoning about "what happens
when I do X":

- **Lead → Customer conversion is trigger-driven, not just client-driven.**
  `trg_lead_converted` (BEFORE UPDATE on `leads`) calls
  `create_customer_on_lead_conversion()`: any time a lead's status becomes
  `converted` (from any non-converted value), it auto-inserts a `customers` row
  (if one linked to that lead doesn't already exist) and sets `is_locked = true`
  on the lead. **This fires from ANY status-change path** — the pipeline board
  drag-and-drop, the status dropdown, bulk status update, all go through
  `updateLeadStatus()`, which just does `leads.update({status})`.
  ⚠️ **Known gap:** the dedicated `convertLeadToCustomer()` service function
  (used by the explicit "Convert" button) does everything the trigger does
  PLUS re-links any pre-conversion receipts (`receipts.customer_id = new customer's id`
  where `lead_id` matches and `customer_id` is still null). The trigger does NOT
  do this receipt re-link. So a lead converted via drag-and-drop or bulk action
  gets a customer record automatically, but that customer's receipt history will
  be missing anything paid before conversion — it'll still exist against the old
  lead_id, just not surfaced on the customer. If this bites someone, the fix is
  either teaching the trigger to do the same re-link, or restricting all
  status-change UI to route "→ converted" through `convertLeadToCustomer()`.
- **`sync_lead_primary_assignee`** (AFTER INSERT/UPDATE on `leads`) — whenever
  `assigned_to` is set, it's automatically also added as a row in
  `lead_assignees` (upsert, no-op if already there). So "primary owner" and
  "co-assignee list" are kept in sync automatically; you never need to manually
  add the primary owner as a co-assignee too.
- **`sync_lead_on_estimate`** (AFTER INSERT/UPDATE/DELETE on `estimates`) — keeps
  `leads.estimate_count`, `leads.last_estimate_id`, `leads.estimate_status`
  denormalized onto the lead row for fast list-page display, using a priority
  order (approved > sent > draft > rejected/other, tie-broken by most recent).
- **`mirror_vendor_payment_expense`** (AFTER INSERT only on `vendor_payments`) —
  auto-creates a matching `expenses` row (category='vendor') when a vendor
  payment with a `project_id` is created, so project cost totals include vendor
  payments without double-entry. ⚠️ **It only handles INSERT** — the function body
  explicitly no-ops on UPDATE and DELETE ("best-effort mirror... user can edit
  expense directly if needed"). So deleting or soft-deleting a vendor_payment
  leaves its mirrored `expenses` row behind, orphaned — project totals will
  overstate vendor cost after a payment deletion unless someone manually removes
  the matching expense too.
- **`notify_admins_delete_request`** (AFTER UPDATE on `leads`/`customers`/`receipts`)
  — fires when `delete_request` flips to true, notifies every admin with a link
  to `/approvals`. This is the backend half of the "non-admins can't hard-delete,
  they can only request" workflow.
- **`sync_profile_admin_flag`** (BEFORE INSERT/UPDATE on `profiles`) — keeps the
  boolean `profiles.is_admin` in lockstep with `role = 'admin'`. Some RLS/helper
  functions check `is_admin()` (role-based), others check `profiles.is_admin`
  directly (older code) — they should always agree because of this trigger, but
  if you ever see them disagree, this trigger is where to look.
- **Every main table also has a generic `trg_audit_<table>`** (AFTER INSERT/UPDATE/DELETE
  → `audit_trigger_fn()`) feeding `/audit-log`, and most have
  `set_<table>_updated_at` (BEFORE UPDATE → `set_updated_at()`) for the
  `updated_at` timestamp. Not called out per-table above since it's uniform.

## 5.6 Storage bucket policies

Three buckets (`attachments` public, `signatures` public, `vendor-docs` private —
see §4/§7). RLS on `storage.objects`:
- **attachments** — fully open to any authenticated user (read/insert/update/delete
  all just check `bucket_id = 'attachments'`), PLUS a special anonymous-insert
  policy scoped to specific path prefixes (`approvals/responses/%`,
  `agreements/signatures/%`, `agreements/signature-pads/%`) so the public
  token-based approval/signing flows can upload evidence without a login.
- **signatures** — public read; write/update/delete restricted to your own
  folder (`storage.foldername(name)[1] = auth.uid()`), i.e. path convention is
  `{user_id}/...`.
- **vendor-docs** — private bucket, gated by `private.can_access_vendor(vendor_id)`
  where `vendor_id` is parsed from the first path segment. That function is
  `is_admin() OR vendor.created_by = auth.uid()` — **not** the same "RM/RE can
  view via vendor_directory" rule that governs the vendor_directory table. So an
  RM/RE who did not personally create a given vendor cannot view/upload/delete
  that vendor's photo/ID/visiting-card docs, even though they can see the
  vendor's name/type/phone. Whether that's intentional (docs are more sensitive
  than directory info) or an oversight (RM/RE "view" permission on vendors
  presumably meant to include seeing the docs too) hasn't been confirmed with
  Subhendu — flag it if it comes up.

## 5.7 Scheduled jobs (pg_cron, `cron.job`)

7 jobs, all `SECURITY DEFINER`:
- **5 daily reminder slots** — `run_reminder_slot('1030am'|'11am'|'230pm'|'5pm'|'8pm')`
  at 10:30/11:00/14:30/17:00/20:00 IST. For every profile, counts that user's
  overdue-followup leads + pending digital_approvals they created + draft/sent
  agreements they created; if the total > 0, inserts a `notifications` row
  ("Pending Reminder") — this is what powers the repeating-siren popup
  (`AdminNotifyPage`'s sibling behavior, see the notification modal work from
  earlier sessions).
- **1 daily "10pm_report" slot** — same counts but phrased as "Today's Summary"
  per-user (includes today's lead-activity count), PLUS a separate team-wide
  "Team Daily Report" sent to every admin only (new leads today, conversions
  today, total activity logs today, team-wide pending counts).
- **`dispatch_due_broadcasts()` every 5 minutes** — the admin broadcast
  scheduler (§ Notifications in prior session notes).

## 6. Edge Functions (`supabase/functions/`)

- **admin-set-password** — lets an admin set another user's password (service-role
  operation, can't be done client-side); verifies the caller is admin via their
  own session token before touching anything.
- **sync-website-lead** — webhook target for the *separate* marketing-website
  Supabase project. On INSERT into that project's leads table, it POSTs here with
  a shared secret (`WEBSITE_SYNC_SECRET` header `x-sync-secret`), and this
  function creates a matching row in this app's `leads` table (parsing budget
  bands and property-type strings into this app's format). **This means leads can
  appear in the CRM without anyone here creating them — check this function before
  assuming all leads come from manual entry or CSV import.**

## 6.5 Vercel-level routing (outside the React app entirely)

`frontend/vercel.json` has two rewrites that run at the edge, before the SPA
loads:
- `/approve-app/:token` → `/index.html` (normal SPA rewrite, lets React Router
  handle it — this is the real interactive approval page).
- `/approve/:token` → `/api/approve/:token`, a **Vercel serverless function**
  at `frontend/api/approve/[token].js`. It checks the User-Agent: real browsers
  get an immediate 302 to `/approve-app/:token` (so end users never notice);
  known crawler UAs (WhatsApp, Facebook, Twitter, LinkedIn, Slack, Telegram,
  Discord, etc.) instead get a small server-rendered HTML stub with per-approval
  Open Graph meta tags (fetched live via the `get_approval_meta_by_token` RPC),
  so a shared approval link shows a real title/description/preview card instead
  of generic SPA boilerplate.
  ⚠️ **Consequence:** the `<Route path="/approve/:token">` that exists in
  `App.js` pointing at `PublicApprovePage` is effectively unreachable in
  production — the Vercel rewrite intercepts every request to that path before
  it reaches the SPA. It's not dead code exactly (it'd work if vercel.json's
  rewrite were ever removed, and it's harmless to leave), but don't spend time
  debugging that specific route thinking it's what's serving `/approve/:token`
  in prod — `api/approve/[token].js` is.
- Agreements have no equivalent OG-preview function (only digital_approvals
  do) — if that's ever wanted for `/sign/:token` links, this is the pattern to
  copy.

## 7. Frontend structure quick-reference

- `App.js` — full route table (§3).
- `contexts/AuthContext.jsx` — session + profile + role, exposes `isAdmin/isRM/isRE/isStaff` booleans and `canManageTeam/canViewAuditLog/canManageTemplates/canManageApprovals` (all just `role === 'admin'` currently, kept as named flags for readability at call sites).
- `contexts/ThemeContext.jsx` — light/dark toggle; dark mode is scoped to `.shell-dark-scope` (sidebar+header only, see git history 2026-04 for why — everything else is forced light including portaled Radix dialogs).
- `utils/permissions.js`, `hooks/usePermissions.js`, `components/auth/PermissionGate.jsx`, `components/auth/PermissionRoute.jsx` — the client permission layer (§2).
- `services/*.js` — one file per resource, thin wrappers around `supabase-js` calls (+ occasional RPC calls). Full function inventory:
  - `adminNotifyService`: fetchAllUsers, sendBroadcast, fetchMyBroadcasts
  - `agreementService`: fetchAgreements, fetchAgreementById, createAgreement, updateAgreement, softDeleteAgreement, sendForDigitalSignature, markSignedPhysical, voidAgreement, buildMergeDataFromSources, renderClauseBody, fetchAgreementByToken, submitAgreementSignature, setIdProofUrls, uploadPublicSignaturePhoto, notifyAdminsAgreementSigned
  - `agreementTemplateService`: fetchTemplates, fetchTemplateById, createTemplate, updateTemplate, softDeleteTemplate, emptyClause
  - `attachmentService`: uploadFile, deleteFile
  - `auditService`: fetchAuditLog
  - `customerService`: fetchCustomers, createCustomer, updateCustomer, addCustomerAssignee, removeCustomerAssignee, requestDeleteCustomer, cancelDeleteCustomer, adminDeleteCustomer, fetchCustomerById
  - `dashboardService`: fetchDashboardData
  - `digitalApprovalService`: fetchApprovals, createApproval, updateApproval, softDeleteApproval, fetchApprovalByToken, submitApprovalResponse, uploadPublicResponsePhoto
  - `estimateService`: buildEstimatorUrl, fetchEstimates, fetchEstimateById, updateEstimateStatus, deleteEstimate, duplicateEstimate
  - `exportService`: exportAllToZip
  - `leadActivityService`: fetchLeadActivities, addLeadActivity
  - `leadPaymentService`: fetchLeadPaymentTotals (pre-conversion receipts against a lead)
  - `leadService`: fetchLeads, addLeadAssignee, removeLeadAssignee, bulkAddCoAssignee, createLead, updateLead, bulkUpdateLeads, bulkInsertLeads, updateLeadStatus, requestDelete, cancelDeleteRequest, adminDeleteLead, convertLeadToCustomer
  - `notificationService`: fetchNotifications, unreadCount, markRead, markAllRead, pushToAllAdmins
  - `profileService`: fetchProfiles, updateProfileRole, updateProfile, uploadSignature, changeOwnPassword, adminSetUserPassword
  - `projectDocumentService`: fetchProjectDocuments, uploadProjectDocument, deleteProjectDocument
  - `projectService`: fetchProjects, fetchProjectById, createProject, updateProject, deleteProject, fetchProjectMembers, addProjectMember, removeProjectMember, fetchExpensesByProject, createExpense, deleteExpense
  - `receiptService`: fetchReceipts, updateReceipt, requestDeleteReceipt, cancelDeleteReceipt, adminDeleteReceipt, deleteReceipt, fetchReceiptAttachments, fetchReceiptAttachmentsPublic, addReceiptAttachment, removeReceiptAttachment, fetchReceiptsByCustomer, fetchReceiptById, createReceipt
  - `reportService`: fetchReportsData
  - `rmReService`: fetchRmReAssignments, assignReToRm, removeReFromRm
  - `trashService`: TRASH_ENTITIES (registry of every soft-deletable table + its label/select), listTrash, restoreItem, restoreMany, purgeItem, purgeMany
  - `vendorService`: fetchVendors, fetchVendorById, createVendor, updateVendor, deleteVendor, uploadVendorDoc, fetchVendorPayments, createVendorPayment, deleteVendorPayment, fetchVendorBills, createVendorBill, deleteVendorBill (role-branches internally, see §2)
- `pages/*.jsx` — one per route, listed in §3.
- `components/{leads,projects,vendors,shared,layout,auth,ui}/` — leads/projects/vendors have feature-specific components; `ui/` is the shadcn/ui primitive library (don't hand-edit these, they're generated); `shared/` has cross-feature pieces (SearchableSelect, StatusBadge, AgreementDocument, LocationMapTile).

## 8. Other files already in this repo — what they are, so you don't re-derive or duplicate them

- **`BMS_HRMS_CHANGELOG.md`** (repo root) — the other tool's own running decision
  log for everything built in the 145-commit hardening pass this file's audit
  discovered. **This is the primary source for *why* something was built a
  certain way**; this ARCHITECTURE.md is the *what/how* reference. Read both.
- **`memory/PRD.md`** — original product requirements doc from the very first
  build (6 phases: Login+Dashboard, Leads, Customers, Receipts, Projects+Expenses,
  Vendors). Useful for original intent, but the live system has grown well past
  it (RBAC, agreements, digital approvals, reports, vendor bills, etc. postdate it)
  — treat as historical, not current spec.
- **`WEBSITE_SYNC_DEPLOYMENT.md`** — step-by-step deployment guide for the
  website→BM-app lead sync (§6, `sync-website-lead` Edge Function). Reference
  this if that pipeline ever needs debugging or re-deploying.
- **`design_guidelines.json`** — the design system tokens actually in use: Light
  theme, "Swiss & High-Contrast" archetype, stone/orange palette
  (`#F97316` accent, `#292524` primary, `#F5F5F4` background), objective/rigid
  tone. Matches the sharp-cornered (`rounded-none`), stone-and-orange look
  throughout the app — check this before introducing new UI patterns/colors.
- **`supabase_schema*.sql` files (root, v2 through v22 + a couple `_fix` variants)**
  — historical migration snapshots, applied incrementally over the project's
  life. **These are a paper trail, not the source of truth** — the actual live
  schema is whatever's in the Supabase project right now (§4-§5.7 of this doc,
  or query it directly); don't assume these files reflect current state, and
  don't edit them expecting it to change anything live.
- **`backend/` (FastAPI + Motor/MongoDB, `server.py` + `requirements.txt`)** —
  dead scaffold left over from the Emergent AI platform's default project
  template ("Hello World" + a `status_checks` stub). Not deployed, not
  referenced by the frontend, not connected to anything real — the whole app
  talks directly to Supabase from the browser. Confirmed explicitly in
  `BMS_HRMS_CHANGELOG.md` too ("Legacy FastAPI/MongoDB code exists but is not
  treated as the active BMS business backend"). Safe to ignore entirely.
- **`test_result.md`, `test_reports/`, `tests/`** — Emergent AI's own automated
  testing-agent scaffold/output. Not something this app's deploy pipeline
  depends on (Vercel just builds `frontend/`); not maintained by Claude.
- **`.emergent/`** — platform metadata for the Emergent AI tool itself, not
  app config.

## 8.5 Fixed incidents worth remembering the shape of

- **2026-09-26 — "Convert to Customer" threw `new row violates row-level
  security policy for table "customers"` for an admin (Subhendu), and
  persisted across two rounds of fixes before the real cause was found.**

  **What it looked like:** every individual condition in `customers_insert`'s
  `with_check` — `created_by = auth.uid()`, `can_access_lead(...)`,
  `is_admin()` — verified true in isolation, and `audit_log` showed the same
  admin successfully writing to leads/estimates/vendor_payments minutes
  before and after. A first fix (schema reload + making `is_admin()` an
  unconditional top-level `OR` in `customers_insert`) did NOT resolve it —
  the error kept recurring on retry.

  **How it was actually found:** raw-SQL RLS simulation in this environment
  (`SET LOCAL ROLE authenticated` + `set_config('request.jwt.claims', ...)`)
  gave inconsistent, unreliable results throughout this investigation and
  should not be trusted — it does not reliably mirror how PostgREST evaluates
  policies for a real request. The reliable technique that finally cracked
  it: mint a **real, valid session** for the affected user from an Edge
  Function via `adminClient.auth.admin.generateLink()` +
  `anonClient.auth.verifyOtp()` (the same mechanism a magic-link login uses —
  no password needed), then drive the exact `supabase-js` calls the frontend
  makes against the real REST API using that session. Trigger the Edge
  Function itself from SQL with the `pg_net` extension
  (`net.http_get(url := '.../functions/v1/<fn>')`, response read back from
  `net._http_response` after a short `pg_sleep`) — this works even when the
  calling environment's own network can't reach `*.supabase.co` directly.
  This let a **bare `.insert()` (no `.select()`)** be tested against a
  **`.insert().select()`** (the pattern the app actually uses) side by side:
  the bare insert succeeded (201, no error) while the one with `.select()`
  failed identically to production. That isolated the real cause.

  **The real cause:** `.insert().select()` makes PostgREST do
  `INSERT ... RETURNING *`, and returning a row re-checks it against the
  table's own **SELECT** policy (`customers_select`, whose logic lives in
  `private.can_access_customer()`) — not just the INSERT policy's
  `WITH CHECK`. `can_access_customer()` called `public.is_admin()` as a
  **nested function call** from inside its own query. Empirically,
  `is_admin()` called this way — nested inside another `SECURITY DEFINER`
  function, itself evaluated as part of a DML statement's implicit
  RETURNING/SELECT-policy re-check — unreliably returns false in this
  environment, even though the exact same `is_admin()` call reliably returns
  true as a plain RPC or in a top-level SELECT (confirmed directly: an RPC
  call to `is_admin()` in the same real session, moments before the failing
  insert, returned `true`). The fix: **inline the admin check** (a bare
  `EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role =
  'admin')`, no separate function call) as its own top-level `OR`, ahead of
  the table-specific `EXISTS` — applied to `can_access_customer` and, since
  the same nested pattern existed in **every other access-control helper**
  (`can_access_lead`, `can_access_project`, `can_access_receipt`,
  `can_access_agreement`, `can_access_digital_approval`, `can_access_estimate`,
  `can_access_vendor`, `can_manage_re`, `can_create_estimate_for_lead`), all
  of them were rewritten the same way pre-emptively — each of those governs a
  table that could hit the identical bug the next time an admin inserts or
  updates a row there with `.select()`. Verified with the real-session
  technique on the full two-step conversion flow (customer insert + lead
  update) end to end before considering it fixed.

  **The general lesson:** if a table's own SELECT-policy helper calls
  `is_admin()` (or any other SECURITY DEFINER helper) as a **nested call
  inside a query**, rather than as a bare top-level `EXISTS`/condition, an
  admin's INSERT or UPDATE **with `.select()`** on that table can fail RLS
  even though the same admin's plain reads and RPC calls work fine. If this
  surfaces again on a table not listed above, apply the same inlining fix
  there. And when a "should obviously pass" RLS failure resists a plausible-
  looking fix, verify with a **real session** (magic-link mint + `pg_net`
  to invoke it) rather than continuing to reason from raw-SQL simulation.

## 8.6 Incident — Google Calendar OAuth tokens dead since 2026-10-12 (diagnosed 2026-12-01)

**Note first:** this whole Google Drive/Calendar/OAuth module (`AdminCalendarSettingsPage.jsx`,
`google-calendar`, `google-calendar-oauth`, `google-calendar-reconcile`, `google-drive-oauth`,
`google-drive-storage` Edge Functions, and the `google_calendar_*` / `google_drive_connections`
tables) was built entirely in the ~7 weeks between this doc's last audit (2026-09-08,
commit `e2b8bf7`) and the latest commit seen at diagnosis time (`f0283cd0`, 2026-10-24).
It has not had a full audit pass yet — only this one incident has been investigated. Treat
the rest of it (Drive's folder-provisioning logic, `schedule_calendar_mappings`,
`schedule_calendar_sync_items`, the `/calendar`-related routes in `App.js`) as undocumented
until a proper pass is done.

**Symptom:** Admin → "Google & System Settings" showed Google Calendar and OAuth Status as
"Not Connected" with a red banner reading "Token has been expired or revoked.", while Google
Drive Storage showed "Connected".

**Root cause — confirmed from data, not guessed:** This is a genuine Google-side rejection,
not an app bug. `google_calendar_master_connections.last_error` holds the literal
`invalid_grant` message Google's own `https://oauth2.googleapis.com/token` endpoint returns
when a refresh token is dead. The timeline nails it down:
- Master calendar connected 2026-10-05 18:30 (`info.sankalpgrp@gmail.com`).
- It refreshed fine once, at 2026-10-12 17:30 — **almost exactly 7 days later** — then every
  refresh attempt since (the `sankalp_google_calendar_reconcile_30m` pg_cron job, every 30
  minutes, for ~7 weeks) has failed with the same "Token has been expired or revoked."
- All 5 employees' **personal** Google Calendar connections (`google_calendar_connections`),
  all created 2026-10-03 to 10-05, show the same pattern: one successful refresh around
  2026-10-09, nothing since. They still read `status: "connected"` in the DB only because
  nothing has actually tried to use them since — the first real sync attempt on any of them
  will hit the identical error.
- Google Drive showed "Connected" only because it was reconnected fresh the same day as this
  diagnosis (2026-12-01). Confirmed via `google-drive-oauth/index.ts` that Drive uses the
  **exact same** `GOOGLE_OAUTH_CLIENT_ID`/`GOOGLE_OAUTH_CLIENT_SECRET` — same Google Cloud
  project, same OAuth consent screen — as Calendar. Unless the underlying Cloud Console issue
  is fixed, Drive's refresh token will die the same way around 2026-12-08.

This 7-day-then-dead pattern, across every single connection made in that window, is the
textbook signature of a Google Cloud **OAuth consent screen stuck in "Testing" publishing
status**: Google hard-caps refresh tokens issued under Testing to 7 days, regardless of scope
or activity, and returns exactly this `invalid_grant` error once they lapse. This is a
Google Cloud Console setting, not something fixable from this repo or Supabase.

**Fix (in Google Cloud Console, for whoever owns that project — not a code change):**
1. APIs & Services → OAuth consent screen → check "Publishing status". If it says "Testing",
   click **Publish App** to move it to Production (Google may require verification for the
   `calendar.events`/`drive` scopes requested — that can take time; there's no code-side
   workaround for the 7-day cap while it stays in Testing).
2. Once published (or if the account type can be "Internal" under a Workspace org — not
   possible here since the connected accounts are plain @gmail.com addresses, which only
   support "External" consent screens), reconnect: admin clicks "Connect Company Master
   Calendar" again, and each employee reconnects their personal calendar from Profile, to
   mint fresh tokens under the corrected publishing status.
3. Do the same for Google Drive before ~2026-12-08, or it will break identically.

## 9. Known gaps found during this audit (not yet fixed — flag before assuming they're fine)

1. **Lead conversion via pipeline drag-and-drop / bulk status change skips
   receipt re-linking** that the dedicated "Convert" button does — see §5.5.
   Pre-conversion receipts become invisible on the resulting customer record.
2. **`mirror_vendor_payment_expense` only mirrors on INSERT** — deleting a
   vendor payment leaves an orphaned `expenses` row, overstating project vendor
   cost — see §5.5.
3. **Vendor document access (photos/ID/visiting card) is creator-or-admin-only**
   (`private.can_access_vendor`), which is narrower than the "RM/RE can view
   vendors" permission the matrix and `vendor_directory` view otherwise imply —
   see §5.6. Unconfirmed whether intentional.
4. **The `/approve/:token` React route is unreachable in production** (Vercel
   edge rewrite intercepts it first) — harmless, but don't debug it thinking
   it's live — see §6.5.

None of these are urgent; they're documented so a future session doesn't
mistake "I found a bug" for "this is new" or waste time re-discovering them,
and so any fix is a deliberate decision with Subhendu rather than an accidental
side effect of unrelated work.

## 10. Things that will bite you if you forget them

- **New table hanging off project/customer/lead?** Write RLS using the
  `private.can_access_project/customer/lead` pattern, not a fresh `true`-based
  policy — a permissive `true` policy (like this doc's author originally wrote
  for `vendor_bills`) gets silently tightened later to match the hierarchy model,
  so save the rework and match it from the start.
- **New vendor-adjacent feature?** Decide admin-only vs RM/RE-safe fields up
  front; RM/RE never see the `vendors` table directly, only `vendor_directory`.
- **Permission matrix and RLS must be updated together.** The client matrix
  (`utils/permissions.js`) controls what's *shown*; RLS controls what's
  *possible*. A mismatch means either a dead button (matrix says yes, RLS says
  no) or an exposed one (matrix says no but nothing stops a direct API call —
  though RLS is the real backstop either way).
- **Postgres enums can't drop values** — `lead_status` still contains
  `quotation_given`/`negotiation` from the old pipeline even though the UI
  moved to a 10-stage flow. Harmless, just don't be surprised finding them.
- **`mirror_vendor_payment_expense`** auto-creates an `expenses` row for every
  vendor payment — any project-cost report summing `expenses` will already
  include vendor payments; don't add vendor_payments on top or it double-counts.
- **Leads can arrive from three places:** manual entry, CSV bulk import
  (`bulkInsertLeads`), or the website sync Edge Function — don't assume a lead
  with no visible creator activity is a data-entry mistake.
- **The estimator (`frontend/public/estimator.html`) is a standalone static HTML
  tool**, not a React page — it's served as a static file and manipulated with
  vanilla JS/DOM, deliberately separate from the router. Edits there use
  `node --check` on extracted script blocks to verify syntax, not the CRA build.
