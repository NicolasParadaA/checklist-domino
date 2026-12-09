# Checklist app — v1 requirements

An internal, mobile-first web app for a small Domino’s Pizza team. The pilot starts at one location. An administrator manages users and inspection templates; workers complete assigned checklists from a phone or computer. The app assumes Wi-Fi or mobile data is available where workers perform inspections.

## 1. Delivery scope

| Delivery | Minimum scope | Success criterion |
| --- | --- | --- |
| **Functional demo** | Two fictitious accounts, one for each role; sign-in and enforced permissions; editable templates by area; assignments and a pending inbox; item results and observations; submission history and corrections. Use an isolated Supabase project and fictitious data. | An administrator and a worker can run the demo scenario in §7 from start to finish. |
| **Full v1 pilot** | Everything in the demo, plus the administrator’s user invitation and account management flow, private photo evidence, PWA installation, and system push notifications for new assignments. | A small team can use the app from its own devices, whether or not individual users enable push. |

## 2. Accounts and permissions

| ID | Requirement |
| --- | --- |
| AUTH-01 | No public registration. An administrator invites users by email, assigns a role, and can deactivate access. Users verify their email, sign in, and can recover access. A deactivated account cannot use protected features. |
| AUTH-02 | V1 has two roles: **Administrador** and **Trabajador**. Administrators manage users, templates and their permissions, assignments, and submitted inspections. Workers cannot create, edit, or publish templates, manage accounts, assign work, or review submissions. |
| AUTH-03 | An administrator can set which roles may view or complete a published template. Viewing a template does not grant access to other workers’ submissions or photos. A worker can submit only for an assignment addressed to them and permitted for their role. Workers can see their own assignments, submissions, and correction reasons. |
| AUTH-04 | Authentication, role, ownership, and account status are enforced by the backend and database policies. Hiding controls in the UI is not authorization. |

## 3. Templates and assignments

| ID | Requirement |
| --- | --- |
| TPL-01 | An administrator creates a checklist template directly in the app, gives it a title, assigns it to an area, and adds, renames, reorders, or removes individually titled items. Example areas: premises, vehicles, and prevention. No external upload is needed to create a template. |
| TPL-02 | Only a published template can be assigned. Publishing changes creates a new version; existing assignments and inspection history keep the version they were created with. Editing or removing an item from a newer version does not change historical answers. |
| ASN-01 | An administrator assigns a published checklist to a specific worker and sets a due date. The worker’s inbox distinguishes pending, due soon, overdue, and returned for correction. The due date is visible to the worker. |
| ASN-02 | The pending inbox is the source of truth. New assignments and returned checklists appear even if the worker’s device does not support notifications, permissions were denied, or the notification was not delivered. |

## 4. Execution, corrections, and history

A **template** defines what to check. An **assignment** records who should check it and by when. An **inspection attempt** records what was submitted. A correction adds an attempt to the same assignment; it is not an edit to the original submission.

| ID | Requirement |
| --- | --- |
| INS-01 | Workers mark each item **«Conforme»** or **«No conforme»**. Use green/red as an aid, not as the only indication. Workers can enter text observations. Require an observation for each item marked **«No conforme»** and reject submissions with unanswered items. |
| INS-02 | In the pilot, workers can take or select photos from their device and attach them as evidence. Images are private, linked to the submission, and visible only to users who can access that inspection. |
| REV-01 | Review is by exception. A valid submission is recorded as **«Enviada»** without waiting for approval. If an administrator reviews it, they can mark it **«Aprobada»** or return it as **«Requiere corrección»** with a reason. |
| REV-02 | A returned checklist is visible to its worker in the history and reappears in their pending inbox with the reason. Resubmitting records a new attempt and preserves the original, including its answers, evidence, and review outcome. The new attempt becomes **«Enviada»**. |
| HIS-01 | Administrators can filter inspection history by area, date, and worker. The history preserves the author, submission date, template version, answers, observations, photos when present, and review outcome for each attempt. A submitted attempt is not silently overwritten. |

**Terminology:** **«No conforme»** is an item result reported by the worker, not an administrative decision to return the checklist. **«Requiere corrección»** means the submission must be corrected or repeated. The prevention lead defines inspection criteria and the procedure for actual equipment issues; the app records results and does not authorize equipment use.

## 5. PWA and system notifications

- **PWA-01 — Installation.** The pilot web app is installable on compatible devices and usable in the browser without installation. It requires an internet connection to use the inspection workflow; offline synchronization is not required.
- **PWA-02 — New assignments.** Send a system Web Push notification for each new assignment to the assigned worker’s enabled, compatible devices. Tapping it opens the assigned checklist, subject to sign-in and access checks. Push failure does not roll back an assignment.
- **PWA-03 — Permission.** Let workers enable notifications explicitly. On compatible iPhone/iPad versions, Web Push requires adding the app to the Home Screen and granting permission. No push is required for upcoming due dates or returns for correction in v1; those are visible in the inbox.

## 6. Technical decisions

| Layer | Decision |
| --- | --- |
| Web frontend | React, TypeScript, and Vite. Responsive layout designed for phones first. Material UI (MUI) for form controls, dialogs, and tables. |
| Data | Managed PostgreSQL on Supabase. Use relational records for profiles, roles, areas, templates, versions, assignments, attempts, and evidence references. Use Row Level Security (RLS) for per-user access. The cloud database is shared across devices; no local database or self-managed VM is needed for the pilot. |
| Auth and administration | Supabase Auth. Use a server-side Supabase Edge Function for privileged invitations and never expose administrative keys in the browser. Configure a custom SMTP provider before sending real invitations or account recovery emails; these emails are separate from assignment reminders. |
| Evidence | Supabase Storage with a private bucket and access rules tied to the inspection. Store photo references in PostgreSQL, not binary images. |
| Hosting | Cloudflare Pages for the Vite frontend; Supabase for managed backend services. Keep demo data separate from pilot data. |
| Web Push | A web app manifest, HTTPS, a service worker, and server-side push delivery to subscriptions registered for the assigned user. The browser does not receive private push credentials. |

Use an isolated project for the demo. Before the live pilot, verify plan limits and costs for storage and email, and test photo access and push on the devices the team will use. Supabase Free is suitable for demo data but can pause for inactivity; consider a paid plan for day-to-day use. PostgreSQL was chosen over a document database for the relationships and history queries. A native app and self-managed infrastructure are not necessary for this scope.

## 7. Acceptance checklist

### Functional demo

- [ ] Create a forklift checklist in the Vehicles area. Add, rename, reorder, and remove items, publish the template, and assign it to the test worker with a due date.
- [ ] Sign in as the assigned worker and find the assignment in the inbox. Verify the worker cannot create templates or submit on someone else’s behalf, including through a direct backend request.
- [ ] Mark an item **«No conforme»**. Verify that an unanswered item or missing required observation blocks submission. Complete the checklist and see **«Enviada»** without admin approval.
- [ ] Publish a change to the template. Confirm the earlier submission still shows the original version.
- [ ] Return the submitted checklist as an administrator with a reason. Verify the worker sees it in the inbox and history, can resubmit, and both attempts remain in history. Verify an administrator can approve the new attempt.

### Full v1 pilot

- [ ] Invite a test user, verify email, sign in, recover access, then deactivate the account and confirm protected access is revoked.
- [ ] From a phone, attach a photo and verify it can be viewed by authorized users but not by an unrelated worker or an anonymous visitor.
- [ ] On a compatible device, install the PWA, enable notifications, assign a new checklist, and verify that tapping the system notification opens the correct assignment. With notifications disabled, verify the new assignment still appears in the inbox.

## 8. Outside v1 and details to validate

- **Outside v1:** offline synchronization, native apps, user-defined roles, recurring assignments, emailed assignment reminders, automatic escalation for **«No conforme»**, and advanced reports.
- **Validate during the demo:** what counts as “due soon” and whether an overdue assignment should still accept a submission. Confirm photo size and retention limits before the live pilot. Confirm the real inspection criteria and handling of actual equipment issues with the prevention lead before using the app operationally.
