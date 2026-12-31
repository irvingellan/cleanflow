# CleanFlow — Decision Log

This file records architectural/product decisions and why they were made.

Decisions can be revised, but changes should be documented rather than silently replacing previous reasoning.

---

## DEC-001 — Use a realtime-oriented backend for the first implementation

Status: Current

Current direction is Firebase / Firestore because realtime operational updates are a central product concept and an early prototype already proved realtime synchronization across devices.

This does not mean Firestore must permanently store every category of CleanFlow data.

---

## DEC-002 — Keep persistence behind services

Status: Accepted

UI/components should not directly depend on Firestore throughout the application.

Reason:

- easier testing
- lower coupling
- easier migrations
- clearer architecture
- easier AI-assisted development

Conceptual architecture:

UI
→ hooks / feature logic
→ services
→ backend

---

## DEC-003 — Browser-first cleaner experience

Status: Accepted

Initial cleaner workflow should not require native iOS/Android application installation.

Reasons:

- lower adoption friction
- cleaners can enter through WhatsApp links
- most required workflows work through mobile web
- native application adds unnecessary early complexity

A PWA may be considered before a native app.

Native application should be justified by concrete requirements such as strong offline behavior, background uploads, advanced location behavior or other browser limitations.

---

## DEC-004 — WhatsApp is a notification/entry channel

Status: Current hypothesis

Do not attempt to move the entire structured workflow into WhatsApp.

Preferred model:

WhatsApp
→ notification / link
→ CleanFlow mobile web
→ structured workflow

For the current manager pilot, a safe Cleaner phone may be used for a
`wa.me` click-to-chat link that prefills the existing reviewed Offer or
assigned-reminder text. The manager still reviews and manually taps Send in
WhatsApp. This creates no sent/delivery state and does not authorize automatic
messages. Sensitive reminder access fields require the existing explicit
manager opt-in; client-report sharing is not included in this handoff.

---

## DEC-005 — Manager and cleaner experiences differ

Status: Accepted

Manager:

- desktop-friendly
- operational dashboard
- calendar
- team
- finance
- exceptions
- realtime activity

Cleaner:

- mobile-first
- simplified
- job-focused
- minimal navigation

They may share the same web application/backend while presenting role-appropriate interfaces.

---

## DEC-006 — Internationalization from the beginning

Status: Accepted

English should be the canonical technical language for code.

User-facing UI should be prepared for i18n.

Likely initial languages:

- English
- Portuguese
- Spanish

Static interface translation and AI translation of user-generated content are separate concerns.

For Cleaner-facing pilot flows, the Cleaner record's allowlisted
`preferredLanguage` (`en`, `pt`, or `es`) controls system-generated messages
and the initial locale of public Offer/Checklist pages. Manager UI language is
independent. Missing or unsupported legacy values fall back to English without
a data migration. A language the Cleaner picks in the Hub or on a public page
stays on that phone, wins there on every later page, and never updates the
Cleaner record. While a link has not answered yet, or is no longer open, the
page cannot know the Cleaner and uses the phone's language. Manager-entered
Property text is included verbatim, never automatically translated.

---

## DEC-007 — Issues are separate from job operational status

Status: Accepted

A job can be:

`IN_PROGRESS`

while simultaneously having:

`OPEN ISSUE`

Reason:

Issues represent operational health/exceptions, not necessarily lifecycle.

---

## DEC-008 — Explicit administrative overrides

Status: Accepted

Managers must be able to intervene when real-world operations deviate from the expected flow.

Overrides should:

- use explicit application actions
- preserve consistency
- generate audit/activity data where appropriate

Direct production database editing should not be normal operational procedure.

---

## DEC-009 — Audit important operational mutations

Status: Accepted

Important events should eventually record:

- actor
- action
- target entity
- timestamp
- source
- relevant metadata

Audit/event design should remain practical and not create unnecessary event noise.

---

## DEC-010 — Design for multiple organizations

Status: Accepted

Do not hard-code the first design partner as the permanent single tenant.

Data ownership and permissions should be organization-aware.

Do not prematurely build a full enterprise multi-tenancy layer, but avoid architecture that makes adding another organization painful.

---

## DEC-011 — Use structured logic before AI

Status: Accepted

If a behavior can be reliably represented by deterministic business rules, use normal application logic.

AI is appropriate later for tasks such as:

- interpreting unstructured messages
- translation
- summarizing activity
- classifying ambiguous reports
- operational assistant queries

Do not use AI to replace simple state transitions.

---

## DEC-012 — Separate structured data from binary storage

Status: Accepted conceptually

Operational metadata belongs in the database.

Large files such as photos should live in object storage.

Database records should store metadata and storage references.

Discovery confirms that a cleaning commonly produces 30 or more photos and that those photos ultimately need to reach the property owner/client. Upload state and client-delivery state must therefore remain distinguishable; storing a photo does not mean it has been delivered.

Provider choice can evolve later.

---

## DEC-013 — Do not prematurely integrate external platforms

Status: Accepted

Hospitable, Guesty, WhatsApp and other integrations are important future capabilities.

First prove the internal operational workflow.

External integrations should be added after the core domain is stable enough to receive their data.

When Guesty and Hospitable synchronization is implemented, it must handle new reservations, date changes and cancellations without requiring routine manual reconciliation. Synchronization should preserve external references, be idempotent and audit meaningful changes.

---

## DEC-014 — Job Invite responses do not assign a job

Status: Accepted

Initial Job Invite statuses are:

- pending
- interested
- declined
- expired
- withdrawn

`accepted` is not a Job Invite status.

A cleaner expresses interest or declines. The manager is responsible for assigning the job.

Assignment is represented by the Job's assignment model, not by adding another
Job Invite status. Legacy Jobs retain direct singular assignment fields;
Assignment-aware Jobs retain manager-created Job-owned Assignment records.

Cleaner responses are private from other cleaners. A cleaner must not see competing cleaners, their responses or the number of other interested cleaners.

In the interface, `interested` may appear as “Tenho interesse” and `declined` as “Não posso”.

---

## DEC-015 — Simplify the initial Job lifecycle

Status: Superseded for the planned model; retained as the current legacy implementation

The initial Job lifecycle is:

`UNASSIGNED → OFFERED → ASSIGNED → IN_PROGRESS → COMPLETED`

`CONFIRMED` is not part of the initial lifecycle. It should be reintroduced only if future discovery identifies a real confirmation step after assignment.

`CANCELLED` and `REOPENED` remain possible future states but are not part of the first vertical slice.

This decision accurately describes the singular-cleaner prototype. DEC-025
records the validated multi-cleaner and QA evolution without retroactively
claiming that the migration is complete.

---

## DEC-016 — Manager controls cleaner assignment

Status: Accepted

For the first vertical slice, the manager manually selects which cleaners receive a job offer.

Cleaners may express interest, but interest never assigns the Job. The manager
chooses the assigned cleaner in the current implementation; the validated future
model allows the manager to create one or more Assignments.

Automatic eligibility rules and cleaner recommendations are deferred until later discovery and implementation. Future recommendations may inform the manager but must not silently take assignment control away from the manager.

---

## DEC-017 — Cleaner mobile link access remains an open decision

Status: Open

Authentication and authorization for cleaner mobile links are intentionally undecided.

This decision must be resolved before implementing the real cleaner mobile invite flow.

Prior Turno and Taskbird experience confirms that unreliable access or team invitations can make the manager perform the cleaner's workflow on their behalf. The eventual access design must be tested for reliable, low-friction mobile use while still protecting property-access information.

---

## DEC-018 — Separate Reservation from Cleaning Job

Status: Accepted

A Reservation represents a guest stay received from Guesty, Hospitable or another source.

A Cleaning Job represents the operational work that CleanFlow offers, assigns, executes and completes.

The records may be related, but they must not be collapsed into one entity or lifecycle. A reservation date change or cancellation is an intake change that may require explicit reconciliation of a related Job. It does not alter the first vertical-slice Job lifecycle by itself.

This separation allows future integrations to synchronize reservation facts without forcing provider-specific states into operational job logic.

---

## DEC-019 — Reuse Property defaults while preserving Job history

Status: Accepted conceptually

Selecting a Property for a Cleaning Job should populate its persistent instructions, access information, checklist, supply requirements and pricing defaults.

Job-specific overrides must not silently change the Property. Later Property edits must not rewrite what applied to historical Jobs.

The implementation may use snapshots, version references or another explicit strategy. The chosen persistence design must preserve historical accuracy and remain auditable.

---

## DEC-020 — Keep financial workflow states explicit and independent

Status: Accepted conceptually

The system must distinguish at least:

- invoice pending/sent
- client payment pending/received
- cleaner payout pending/paid

These dimensions must not be collapsed into one generic financial status. A sent invoice can remain unpaid, and a cleaner can be paid before the corresponding client payment is received.

Financial totals and profit should be derived deterministically from underlying charges, compensation, adjustments and payment records. Automated invoicing and bank-transfer reconciliation remain future capabilities pending further workflow design.

---

## DEC-021 — Development Firestore access requires authentication

Status: Current development foundation

Firestore denies access by default. During development, any authenticated user is temporarily treated as the manager only for `organizations/cleanflow-demo/**`.

This is not production-ready multi-tenant authorization. Before production or multi-user use, rules must authorize organization membership and roles. Cleaner and client/owner access must use narrower, role-appropriate permissions.

---

## DEC-022 — Public cleaner offer links are server-mediated bearer capabilities

Status: Accepted for the prototype

Cleaner offer links must not grant anonymous Firestore access. An authenticated manager creates an opaque, high-entropy token in the browser; only its hash and expiry are stored on the linked Offer document. A public HTTPS Function resolves that hash server-side and returns only a cleaner-safe projection of one offer.

The public Function may update only its linked offer from `PENDING` to `INTERESTED` or `DECLINED`; this response never assigns a Job. The Function enforces an expiry (seven days in the prototype; DEC-066 since 2026-12-31). A legacy Job must remain `OFFERED`; an Assignment-aware Job may remain available through `ASSIGNED` so the manager can build a pre-start team roster, but becomes unavailable at `IN_PROGRESS`. These checks are intentionally centralized so later lifecycle-based expiry rules can replace or extend the initial duration.

**Cleaner acknowledgment v0:** after a v2 interested Offer creates the current
active Assignment, the same current public Offer capability may record an
idempotent `cleanerAcknowledgedAt` plus `cleanerAcknowledgedOfferId` on that
Assignment. The Function revalidates the capability and exact active
Offer-to-Assignment relationship. This is an operational acknowledgment, not
identity verification, a lifecycle state, an Offer response, a start gate, or
a payment signal. Legacy Jobs without that relationship are not retrofitted.
The two acknowledgment fields remain server-owned in Rules; ordinary manager
roster writes keep their existing atomic checklist-context revision guard.

The public projection may include only the snapshotted `offeredCompensation` for
the linked Cleaner. A pre-snapshot legacy Offer may use its single-cleaner Job
`cleanerPayout` fallback; Assignment-aware Job-level amounts are ambiguous and
must not be exposed as each cleaner's compensation. This amount is an offer, not
a paid-state record. The projection excludes client price, margin, generic
manager notes, property access data, other cleaners and other Offers. Firestore
rules remain authenticated-manager-only until narrower role authorization is
designed.

---

## DEC-023 — Development demo data is server-authorized and explicitly marked

Status: Accepted for the prototype

The Dev Center creates only fictitious, batch-scoped records through authenticated
server functions. Every generated record carries `demoSeed`, `demoSeedBatch`, and
`demoSeedScenario`; cleanup may target only those marked records. The user interface
is shown only after a server-side Firebase Auth UID allowlist check, and
generation/cleanup functions enforce that check again so hiding the interface is not
the authorization boundary.

Generated reference Clients, Properties, and Cleaners are separate from normal
operational records. As of Issue #57 (2026-10-03), generation/clear/reset are
restricted to `demo-cleanflow` emulators or an exact dedicated Sandbox project
allowlist; production and unknown projects fail closed. Frontend bindings and
full-origin navigation cannot hot-swap Firebase projects. Hosting preparation
reuses the SHA-pinned existing pipeline, validating environment/project as well.
Cleanup preserves modified batches, workflow children and surviving references;
edit authority is exact document creation/update metadata, not business fields.
Surviving Job children protect references transitively; unknown history fails
closed. Reset refuses protected history instead of recursively erasing it. Synthetic
Weekly Close fixtures may carry REAL provenance solely to exercise the existing
REAL-only view, but retain every demo seed marker. See
[Sandbox activation boundary](SANDBOX_ENVIRONMENT.md); its Spark Hosting/Auth/
Firestore core is provisioned, while Functions/Storage remain billing-gated.
Environment navigation/build visibility has a separate exact build-time developer
email allowlist, solely public UI metadata. It does not depend on Functions, grant
data access or authorize Dev Center. Manager membership and privileged server
authorization remain independent and unchanged; no production provider fallback.

---

## DEC-024 — Model team work with per-cleaner Assignments

Date: 2026-08-29
Status: Accepted direction; manager-roster persistence partially implemented

A Job remains the operational aggregate. A Cleaner Assignment becomes the
separate entity representing one cleaner's participation in that Job.

Reasons:

- one Job can require multiple cleaners;
- each cleaner needs independent execution, hours, compensation, and payout
  state;
- an Offer records interest, while an Assignment records the manager's actual
  selection;
- a single `assignedCleanerId` cannot safely represent team work.

The persistence direction is a Job-owned Assignment collection with a canonical
Cleaner reference and historical snapshots. Assignment-aware manager roster
persistence now exists; per-Cleaner execution/timing and future financial state
remain planned. Most Jobs are expected to use one Cleaner, with team work an
exceptional supported case. Existing singular fields remain legacy compatibility
data until an additive migration is complete.

---

## DEC-025 — Separate Job lifecycle from Assignment lifecycle and optional QA

Date: 2026-08-29
Status: Refined by DEC-032 for normal pilot completion; detailed future review
edge cases remain open

Cleaner execution and Job completion remain distinct business concerns. Future
submission/review states may support hours or exceptional quality work, but
they are not the mandatory normal design-partner pilot completion boundary.

**OPEN QUESTION:** exact behavior for partial team completion, late additions
to a team, and exceptional manager completion requires workflow design before
implementation.

---

## DEC-026 — Separate client pricing from cleaner compensation

Date: 2026-08-29
Status: Accepted direction; monetary representation remains open

Jobs may have fixed or hourly client pricing. Each Cleaner Assignment may
independently have fixed or hourly compensation.

Client-billable hours and cleaner-payable hours are separate concepts. Cleaner
pay may be calculated from manager-approved hours or fixed compensation, then
explicitly overridden by a manager when necessary. The approved payable amount
must remain historically stable.

**OPEN QUESTION:** client-billable-hour policy for multi-cleaner hourly work,
currency representation, rounding, and adjustment behavior require a focused
financial design before implementation.

---

## DEC-027 — Use an additive legacy migration for the Assignment model

Date: 2026-08-29
Status: Accepted

Do not destructively rewrite historical Jobs. Legacy singular fields such as
`assignedCleanerId`, `assignedCleanerName`, `cleanerPayout`, `payoutId`, and
`payoutPaidAt` remain readable. New Assignment-aware services must use safe
legacy fallbacks until records are explicitly migrated or naturally replaced by
newer Jobs.

Migration code must preserve canonical IDs, historical snapshots, and payment
auditability. It must not infer hours from timestamps or invent invoice/payment
state for legacy records.

---

## DEC-028 — Keep invoices separate from cleaner payouts

Date: 2026-08-29
Status: Accepted direction; implementation planned

An Invoice is a Client-facing financial aggregate that can contain multiple Job
line items. Invoice delivery state and client payment/reconciliation state are
separate from Cleaner payout state.

A payout can occur independently of client payment. The system must not use one
generic payment status to represent either concern.

**OPEN QUESTION:** invoice generation, delivery, payment allocation, and
reconciliation workflow remain to be designed.

---

## DEC-029 — Rescheduling requires audit history and context preservation

Date: 2026-08-29
Status: Accepted; implemented and deployed to the controlled pilot on 2026-09-26

Rescheduling is a first-class operational change. A date/time change must
record previous and new schedule context, actor, timestamp, and revision. It
must not silently delete, overwrite, or discard related Offers, Assignments, or
operational history.

The bounded pilot implementation allows an active organization manager to
reschedule only non-archived `UNASSIGNED`, `OFFERED`, or `ASSIGNED` Jobs. Job
schedule fields and `scheduleRevision` are server-written through one callable;
the current Job update, `scheduleRevision`, `checklistContextRevision`, and
`scheduleHistory/{scheduleRevision}` record commit atomically. Missing revisions
mean `0`. Browser clients cannot directly change schedule fields. Existing
Offers and Assignments are preserved and their interest, decline, execution,
and compensation data are not rewritten.

Schedule editing is blocked once the Job's initial Checklist Run exists because
its schedule is part of a frozen snapshot and any cleaner capability is bound
to that context. Editing is also blocked for archived, `IN_PROGRESS`, and
`COMPLETED` Jobs. After a successful change the manager is reminded that
manually sent external communication may need to be resent.

**Issue #58 extension.** An active Assignment on an eligible rescheduled Job
receives a private confirmation for that revision. A cleaner can respond once
through her active Hub session. A decline deactivates her exact Assignment and
commits its audit and a manager notice. A response to an older revision cannot
change the current schedule or roster. Pending authorized Offers use the current
schedule and a closed automatic batch keeps its history and close marker. A
manager can issue a separate manual replacement request after a vacancy. The
existing push channel links to the signed-in Inbox and the optional WhatsApp
handoff opens a draft on manager action.

---

## DEC-030 — Keep public and cleaner-facing data intentionally narrow

Date: 2026-08-29
Status: Accepted

Public offer links and future cleaner-facing views must expose only the data
needed for that cleaner's current action. They must not expose client charges,
business profit, other cleaner compensation, internal notes, unrelated Offers
or Assignments, private financial state, or unapproved sensitive property data.

This extends DEC-022 as per-cleaner compensation and team assignments are
introduced. Authorization and safe payload projection belong at the service or
server boundary, not solely in UI hiding.

---

## DEC-031 — Reminder policy remains an operational-design question

Date: 2026-08-29
Status: Open

Cleaner reminders and weekly payroll reminders are validated needs. Their exact
cadence, delivery channel, time-zone model, retry policy, idempotency behavior,
and user controls have not been decided. Scheduled automation must wait for the
Assignment, pricing, payout, and reschedule foundations it depends on.

---

## DEC-032 — Pilot normal completion, evidence, and manual reminders

Date: 2026-09-07
Status: Accepted pilot direction

Most Jobs use one Cleaner; multi-Cleaner work remains an exceptional supported
case. Assignments remain the correct entity for individual team execution and
time, while the Job remains the operational aggregate. Normal Job-level
checklists/photos may be supplied by one Cleaner and can arrive after cleaners
leave. Manager QA is not required before normal completion.

Rare corrections/callbacks after completion require a future explicit Issue or
callback workflow rather than a routine `NEEDS_CORRECTION` Assignment state.
During the active gradual pilot alongside the existing spreadsheet, Cleaner
reminders remain manager-reviewed copy-and-paste messages. Manager planning and
execution push summaries are governed separately by DEC-035.

---

## DEC-035 — Pilot manager planning and execution push reminders

Date: 2026-09-09
Status: Accepted pilot direction

The pilot sends manager-only, privacy-conscious push summaries at 19:00
America/Los_Angeles for the next local calendar day and 07:00
America/Los_Angeles for the current local calendar day. A reminder uses the
Job's current `scheduledDate`, excludes archived and non-operational Jobs, and
contains counts rather than property, pricing, access, or note data. Zero-Job
windows send no push.

Each organization/date/window has one durable Firestore delivery claim. Since
FCM offers no idempotency key, the pilot chooses at-most-once delivery to avoid
duplicate manager notifications during scheduler retries. Email, WhatsApp,
Cleaner, payroll, and configurable per-user/organization timezone reminders
remain deferred.

The server transport defaults to FCM and may be explicitly switched to
OneSignal for a controlled migration. A claimed reminder window uses exactly
one transport; it never sends through both providers and never automatically
falls back after an ambiguous provider result. OneSignal targets the existing
active manager-device audience by Firebase Auth UID as its External ID; a
future OneSignal-only manager registry remains deferred.

Amendment 2026-12-05: the 07:00 push becomes a morning summary. It covers
today's operational Jobs plus a preview of tomorrow's, and lists what needs
doing: Jobs without a cleaner (today and tomorrow) and the cleaners on
ASSIGNED Jobs who have no valid manual reminder for the current schedule
revision (counted per cleaner). It is skipped only when both days have zero operational Jobs. The
19:00 summary, the delivery key (organization, today's date, window) and the
counts-only privacy rule are unchanged.

---

## DEC-036 — Organization membership is the pilot manager authorization boundary

Date: 2026-09-19
Status: Accepted; deployed to the controlled pilot

An active Manager membership at
`organizations/{organizationId}/members/{uid}` is required for direct manager
access. A qualifying record has `role: "MANAGER"` and `active: true`.

Firestore and Storage rules apply this membership to the explicit operational
collections that the browser currently uses. Membership records are
server-provisioned: a browser may read only its own record and cannot create,
change, delete, or list memberships. Unrecognized collections, server-owned
metadata, and future checklist namespaces remain default-deny.

Server manager callables use the same membership definition. Manager-device
enrollment and reminder recipient selection re-check it, so a revoked member
cannot retain manager notification access through an earlier device record.
Public Offer links remain server-mediated bearer capabilities and do not gain
general authenticated access.

Issue #48 client recovery (Hosting deployed 2026-09-30; recurrence observed 2026-10-01) explicitly
verifies membership with a server-only read before attaching the revocation
listener. Each attempt has a seven-second deadline and a generation guard;
one automatic retry is followed by recoverable error/offline UI. Manual retry
and debounced pageshow/visible/online events can start a fresh verification
while unverified. Cached snapshots never grant access, temporary failures do
not imply membership denial, and successful authorization does not restart
unnecessarily. Startup diagnostics remain a bounded session-local trace:
existing backend telemetry requires manager authorization and account IDs,
so it is unsuitable for this pre-authorization, identifier-free evidence.

The recurrence hotfix adds an 18-second absolute unresolved-session deadline
across automatic/lifecycle retries. Lifecycle signals cannot replace an active
read or renew that deadline; expiry locks background recovery until manual
Try again starts a fresh window. Success closes the window only after the
revocation listener attaches without failure. Late callbacks are ignored and
overdue callbacks/resume enforce the wall-clock bound even if timers were
suspended. This hotfix (`edc71c4`) was integrated into main and deployed to
Hosting only on 2026-10-01; real iPhone/PWA validation remains outstanding.

---

## DEC-037 — Checklist capabilities bind to a monotonic Job context revision

Date: 2026-09-20
Status: Accepted; capability and cleaner draft/review path are deployed to the controlled pilot

Each cleaner checklist capability binds to its Job's
`checklistContextRevision`. Missing legacy fields mean revision `0`; a context
change advances the value exactly once and never resets it. The initial eligible
execution set is `ASSIGNED` and `IN_PROGRESS`, so movement within that set does
not invalidate the same capability context.

Property reassociation, schedule changes, archive/restore, legacy or v2 cleaner
identity changes, and Assignment create/remove/activity changes advance the
parent Job revision atomically. Price, payout, payment, notes, provenance, and
checklist answers do not. This prevents a stale capability from becoming valid
again after an A→B→A context change.

Phase 5B uses one fixed, server-owned capability record beneath the initial
Checklist Run. A manager receives a new opaque 32-byte token only at issue or
replacement time; Firestore retains only its SHA-256 hash, current Job context
revision, cleaner scope, expiry, and revocation state. Reissuing replaces the
single active hash, so an earlier link cannot be resurrected. Public reads are
Function-mediated, revalidate the immutable Run, Job archive/eligibility,
assignment scope, expiry, and revision on every request, and expose only the
allowlisted frozen cleaner snapshot. Cleaner draft persistence, evidence,
review handoff, manager approval, and manager notification are separate
implemented workflows; production use of a link does not prove the complete
photo-backed journey reliable.

Cleaner draft edits remain server-owned and receipt-idempotent. The browser may
retain a small local recovery record, but a newer server revision enters an
explicit conflict state rather than silently replaying stale edits. This is a
pilot reliability boundary, not offline sync or multi-device collaboration.

Phase 5C.4 adds `READY_FOR_REVIEW` only to the Checklist Run lifecycle. A
capability-authorized cleaner may atomically hand off the exact saved draft
revision once; the Run retains the request hash as its idempotency receipt and
becomes read-only. An active manager may explicitly approve that reviewed Run
to complete an eligible Job once. This is not Assignment completion or payment
completion: it preserves payouts and payment records unchanged.

Phase 5D.1 adds one deliberately narrow evidence boundary for the validated
frozen `living-belongings` requirement: one JPEG, PNG, or WebP image up to
5 MB may be uploaded only while the Run is `DRAFT`. The browser submits bytes
only to the existing bearer-capability endpoint; the server derives the object
path, validates image signatures, stores the private object, and writes the
server-owned evidence metadata. Public and manager projections never include a
Storage path or download URL. A content-addressed object path makes an
uncertain retry idempotent, while the evidence document remains the source of
truth. The ready-for-review handoff requires this frozen photo. A separate
active-manager approval may then complete the eligible Job without completing
payment or payout. HEIC/HEIF conversion and additional photo requirements
remain deferred.

---

## DEC-038 — Client reports are read-only views of a locked Checklist Run

Date: 2026-09-23
Status: Accepted; report-link path is deployed to the controlled pilot; real client use is not yet proven

A manager may create a client-facing report only after its Checklist Run reaches
`READY_FOR_REVIEW`. The report must be derived from the Run's immutable
`propertySnapshot`, `jobSnapshot`, and `resolvedDefinition`, the exact saved
draft revision locked by the Run, and server-owned saved evidence. It must not
re-read current Property defaults or mutable Job fields to reconstruct the
historical report.

The report uses one server-issued, unguessable bearer capability per Run. Only
its SHA-256 hash is persisted; the plaintext is returned only when issued so
the manager can copy/open the link. The capability expires after seven days
and can be replaced or revoked by an active organization manager. Public reads
are GET-only, no-store, no-referrer, and do not mutate domain data. The public
projection is limited to Property name, service date, frozen checklist labels
and answers, inventory labels and answers, cleaner-entered issue/general notes,
and saved required evidence.

The report must not expose access information, manager/internal notes,
client/cleaner private contact data, prices, payouts, Firebase IDs, storage
paths, or capability metadata. Link possession grants read access only to this
report; it does not create a client account or authorize checklist edits.
Managers share links manually. Email/WhatsApp integration, PDF generation,
client portals, and automatic email/WhatsApp remain out of scope. Report
creation/opening is read-only: it does not complete the Job or change payment;
manager approval/completion is a separate workflow.

---

## DEC-039 — Enforce a bounded required cleaner count per Job

Date: 2026-09-26
Status: Rejected hard full-team start gate for the pilot; implementation held outside deployable main and not deployed

The exact implementation commit `b4b35bf` and its tests remain on
`hold/required-cleaner-count-2026-09-27`. Deployable main has reverted its
runtime/UI, callable Functions, and capacity/start Rules. The following
describes the held implementation, not current runtime or approved pilot policy.

The implementation treats `requiredCleanerCount` as the number of active
Cleaner Assignments needed before a Job may start. Newly created
Assignment-aware Jobs persist an explicit default of `1`; the control is
bounded to integers `1` through `4`. Missing values on existing Jobs, including
legacy Jobs, read as `1`; do not bulk-migrate records. Legacy singular-cleaner
Jobs continue to use their existing cleaner fields and must not receive
synthetic Assignment records.

Offer selection and interest remain independent of capacity. A manager may
offer to more cleaners than required, and extra `INTERESTED` Offers remain
unchanged when capacity is full. Only an active organization manager can
assign, remove, or replace a cleaner, change the required count, or start the
Job. Server transactions enforce Assignment capacity, projection consistency,
the pre-start count-edit window, and the full-team start gate. Browser clients
cannot directly mutate Assignment records, the roster/count projection, the
schema-version discriminator, or start a Job. These changes do not divide or
rewrite Offer compensation, alter payment/payout state, or advance individual
Assignment execution; the Job remains the overall lifecycle owner.

The technical implementation passed review (`KEEP AS-IS`) before Gabi's product
decision, but Gabi rejected a hard block on starting until the full requested
team is assigned. Do not reintegrate or deploy `b4b35bf` as-is. A possible
nonblocking count or warning is a separate product/design decision; rejection
of the hard gate does not approve a replacement implementation.

---

## DEC-040 — Pilot Evidence Gate

Date: 2026-09-26
Status: Accepted operating rule

During the Gabi pilot, optimize for learning and adoption, not feature count.
Implement a real blocker, a repeated direct workflow need, or a validated
bounded requirement. For hypotheses, prefer the cheapest useful experiment;
park speculative expansion until real-use evidence supports it. Preserve
necessary privacy/security boundaries, but do not add proactive hardening
without a concrete failure or risk.

Keep **implemented**, **deployed**, **validated by Gabi**, and **proven in real
use** distinct. A technical review does not validate the underlying product
policy. Page-load telemetry is diagnostic, not an adoption metric; a minimal
read-only Pilot Scorecard may summarize real Jobs, upcoming-work coverage,
Offers, submitted Checklists, client reports/opening where measurable, and Job
completion. It does not require an analytics platform.

---

## DEC-041 — Manager Fast Path V2 keeps Assignment, checklist, and completion explicit

Date: 2026-09-29
Status: Pilot workflow integrated into `main` at `5f14d63` and deployed on 2026-09-29; real-use validation pending

For a non-archived schema-v2 Job in `UNASSIGNED`, `OFFERED`, or `ASSIGNED`, an
active organization manager may directly select an active Cleaner and create
an Assignment without an Offer response. This does not change existing Offers
or represent Cleaner acknowledgment. The manager action creates an auditable
Assignment source and advances the Job's checklist context revision; it does
not auto-assign from interest or impose the rejected full-team start gate.

A checklist remains optional for Job completion. If no initial Checklist Run
exists, an active manager may explicitly complete a non-archived `ASSIGNED` or
`IN_PROGRESS` Job after confirmation. The server checks the Job and Run in one
transaction, records `completedAt`, and advances checklist context. This
no-Run completion path remains closed whenever a Run exists. A completed Job
cannot create a new initial Run. Completion does not mark client payment or
Cleaner payout paid.

**2026-09-29 pilot clarification (deployed; real-use validation pending):** a
saved `DRAFT` Run can be explicitly abandoned by an active manager when the
service does not require a checklist. One server transaction marks the Run
`ABANDONED`, revokes its active cleaner capability, and completes the eligible
Job, preserving the draft, evidence, and history. This is not a Cleaner review
submission. Once the Cleaner sends a Run to `READY_FOR_REVIEW`, abandonment is
denied and the existing manager review/approval path remains required. A
context-invalidated DRAFT link may instead be deliberately reissued for its
assigned Cleaner without creating another Run or losing saved answers.

An assigned-cleaner reminder may optionally bundle one current checklist link
with the existing manager-reviewed message. Preparing the link creates a Draft
Run if absent and issues a capability for that Cleaner. An existing active
capability requires an explicit replacement warning; the older link is revoked
when replaced. Only one link is active per Run, including team Jobs. The
manager must copy the message or open WhatsApp and send it manually; link
preparation or opening WhatsApp records no sent/delivered state. Simultaneous
multi-cleaner checklist participation is not part of the pilot (DEC-042).

---

## DEC-042 — One assigned Cleaner owns the pilot checklist on team Jobs

Date: 2026-09-29
Status: Validated pilot policy; no model change

For a Job with two or three assigned Cleaners, the manager may use one assigned
Cleaner as the checklist-responsible person. The current one-active-Cleaner
checklist capability per Run is acceptable for the pilot. Simultaneous
multi-Cleaner checklist editing or access is not required. This does not change
Assignment ownership, Job completion, or the identity limits of a bearer link.

---

## DEC-043 — Bounded manager operation diagnostics for Job Detail

Date: 2026-09-29
Status: Deployed 2026-09-29; real-use validation pending

For the two-manager pilot, measure the six independent Job Detail reads with a
shared wrapper and one random, non-operational page-visit identifier. Store
only allowlisted coarse timing/result and existing session/device metadata in
append-only, manager-authorized `managerOperationEvents`; never store record
IDs, content, links, tokens, prices, or raw errors. Preserve existing page-load
telemetry and parallel reads. The internal diagnostic view uses a bounded
recent-event query and a simple visit waterfall; it is not a general tracing
platform. Defer a formal time-to-actionable metric until its action gates are
defined and observable without a misleading aggregate.

---

## DEC-044 — Pilot Notification Lab separates channel evidence from phone display

Date: 2026-09-29
Status: Deployed 2026-09-29; real-device validation pending

Manager devices may report a coarse, token-free permission/service-worker/FCM
health snapshot through a manager-authorized callable. Identical reports are
throttled; changed states update promptly. The existing Dev Center developer
UID gate protects an explicit one-device synthetic FCM test. Its server-owned
claim/cooldown and audit permit one attempt without automatic retry or provider
fallback. A test cannot accept arbitrary push copy, bearer tokens, or Job data.
FCM acceptance is provider evidence only, never proof that a phone displayed
the notification. Browser permission must be observed on that browser or via
its latest reported snapshot; registration metadata alone cannot establish it.

Issue #53 adds an explicit current-device self-test for any active manager,
separate from the unchanged advanced developer test. Its callable accepts only
the existing local UUID and confirmation, derives `SHA256(uid:deviceId)`, and
rechecks membership/registration ownership while claiming a manager-wide
60-second cooldown. Server-only `currentDeviceNotificationTests` audits and
`currentDeviceNotificationTestCooldowns` beneath the organization contain no raw
tokens or customer data; browser access remains default-deny.

The fixed test includes a Web Push notification payload. Foreground display
requires actual FCM receipt, not an API acceptance response; the worker avoids
duplicating SDK background display. The provider attempt is bounded to 15
seconds. Only a durably audited, conclusive invalid-token rejection permits one
changed-token recovery within the cooldown; UNKNOWN/timeout never does.
Passive registration cannot overwrite that explicit refresh. Scheduled
reminders, OneSignal and operational copy remain unchanged. Physical display
still requires real-device observation.

## DEC-045 — Operational manager notifications follow committed event claims

Date: 2026-10-01
Status: Integrated into main and deployed on 2026-10-01; operational real-device validation pending (Issue #55)

The first public Offer `PENDING → INTERESTED` response and first acknowledgment
of an exact active Offer-backed Assignment create their server-only Job
`managerNotificationDeliveries` event in the business transaction. Checklist
`DRAFT → READY_FOR_REVIEW` retains its existing Run-level event. No FCM call
occurs inside a retryable transaction or as unawaited post-response work.

Interest identity uses organization, Job, Offer and its existing server-generated
creation timestamp: normal same-ID re-invites are distinct. Timestamp-less
legacy Offers use one conservative receipt per stable ID, without rejecting a
later business response. Acknowledgment identity includes Assignment and source
Offer; it does not notify for direct Assignments without the supported public
acknowledgment relationship. Events freeze only the safe Property display name
to avoid delayed-context copy drift; contacts/access/financial data and bearer
tokens are excluded. No old business records are backfilled.

Each trigger transactionally claims `PENDING → SENDING` before one FCM attempt.
FCM has a 15-second deadline; uncertain outcomes and claim/outcome-write gaps are
not automatically retried, trading possible missed notifications for duplicate
avoidance. One healthy registration can be accepted even when another is stale.
Active-manager membership/organization remain authoritative at selection.
Five-second cleanup disables only a conclusively invalid, still-matching
token/owner/organization; failure cannot replace a known provider result.

`acceptedByFcmDevices` means provider acceptance, not phone display.
`failedDevices` counts SDK non-accepted results, including the uncertain
`unknownDevices` subset; confirmed rejections equal their difference. For a
whole-batch timeout/unreadable outcome, acceptance/failure counts are unknown
and `unknownDevices` records the known target count. No provider migration,
generic event bus, delivery retry system or new schedule policy is introduced.

The existing manager foreground FCM handler accepts only the fixed operational
event types and the synthetic self-test. Normal successful registration attaches
it once; only actual receipt may display a notification, with an authenticated
root destination and stale-account suppression. Background worker behavior is
unchanged. Neither local handler nor provider acceptance verifies OS display.

## DEC-046 — Cleaner self-service schedule reads a server-written projection

**Status:** Proposed (local candidate `feature/cleaner-hub-real-v1`, not deployed).

**Context.** Cleaners must see their own current Jobs without asking the manager.
Job documents carry client prices, payouts, notes and guest names, and Firestore
rules cannot hide individual fields, so cleaners cannot read Jobs directly.

**Decision.** Keep Jobs, Offers and Assignments as the only source of truth.
Firestore triggers maintain `organizations/{org}/cleanerAgenda`, a minimal
cleaner-safe projection recomputed transactionally per Job. Cleaners authenticate
with a Firebase account linked once through a manager-issued, single-use, hashed
access code; a revocable `CLEANER` membership, not token claims, authorizes reads.
Checklist and Offer actions reuse the existing capability and public Offer services.

**Consequences.** Realtime updates without per-field rules or a second scheduling
system; eight more Functions and one IAM permission (custom-token signing) in
Production; projection documents to clean up later (TTL). Phone/email sign-in and
cleaner push notifications are deferred.

## DEC-047 — Authenticated acceptance fills available slots in an automatic offer batch

**Status:** Implemented for review in Issue #86. Enabling it in Production
requires a separate release.

**Decision.** When the feature is enabled, eligible new schema-v2 Jobs with an
empty roster and no previous Offers or Assignments default to automatic. A
manager can select manual distribution before sending. Each new automatic batch
freezes capacity at 1–10. Each authenticated invitee can reserve one available
spot once. The server writes the Assignment, roster, acceptance and manager
notice in one Firestore transaction. Public links point to the signed-in
agenda; only the authenticated recipient can answer.

The batch closes permanently when full, or when a manager assigns or removes
a cleaner directly. A manager can fill a vacant spot within the frozen
capacity after closure. On each automatic assignment, the manager receives
one notice. Filling every spot creates one additional notice.

**Consequences.** Existing manual Offers and unversioned automatic batches
keep their interpretation. The agenda projects the recipient's state without
revealing other recipients. The existing checklist and payout boundaries apply.
See [First Accept Wins V1](FIRST_ACCEPT_WINS_V1.md) for the current contract and
rollout checks.


## DEC-048 — Persist notification history independently of push

**Status:** Implemented in the local Issue #85 candidate.

Extend existing source events and Firebase Auth, Firestore and FCM. Persist
recipient-scoped Inbox records and separate read/open receipts from transport
receipts. Use an additional-device access code for up to eight explicitly
linked cleaner sessions. Default cleaner FCM dispatch to disabled pending a
separate messaging app configuration and authorized physical pilot. Treat
ambiguous outcomes as unknown and retain the durable event without resending.
See [Notifications V1](NOTIFICATIONS_V1_85.md).

---

## DEC-049 — Manual Offers close when every spot is filled (non-blocking spot count)

Date: 2026-11-06
Status: Accepted for the pilot (FB08/FB09); implemented on `claude/operations-evolution`, not yet published

The design partner reported that, after confirming one interested cleaner for a
single-cleaner Job, the other cleaner's link still looked available and her answer
stayed as an open decision with only "Confirm".

An Assignment-aware Job may carry `requiredCleanerCount` (integer 1–10; missing
means 1). It is a **non-blocking** count: it never gates starting or completing
the Job, unlike the rejected hard team gate in DEC-039, and a manager can always
add another cleaner explicitly ("Add as another cleaner" raises the count).

- When the roster reaches the count, every other manual invitation is derived as
  unavailable for its recipient: the public link answers `offer_already_taken`,
  an open tab cannot record a response (the server transaction re-checks), and
  Minha agenda shows the invite as filled. The winner is never named.
- Cleaner answers are never rewritten. The manager's explicit decisions are stored
  beside the answer: `managerDecision` `NOT_SELECTED` (decline an interested
  cleaner) or `WITHDRAWN` (withdraw an unanswered invite), with
  `managerDecisionAt`/`managerDecisionByUid`. "Reopen" clears the decision and
  keeps the previous one in `previousManagerDecision*` fields.
- Removing an Assignment or raising the count reopens the remaining invitations.
- Automatic (#86) Offers keep their own claim/close contract; this rule applies
  only to manual Offers.

---

## DEC-050 — Per-Property checklist template edits and shared cleaner access

Date: 2026-11-06
Status: Accepted for the pilot (FB07, FB06, FB01); implemented on `claude/operations-evolution`, not yet published

**Checklist template (FB07/FB06).** A manager edits a Property's checklist from
the Property screen. `checklistSettings.itemOverrides` renames, hides, reorders or
makes a standard item optional (optional = "Not applicable" allowed, which the
existing submission rule already accepts); additional items, inventory items
(rename/hide) and "photos to take" (`requiredPhotoTypes`) use the existing
settings. Edits apply only to Runs created afterwards: every Run already freezes
`propertyChecklistSettingsSnapshot` and `resolvedDefinition`, so work in progress,
under review or completed is never rewritten. The required-photo item keeps its
evidence contract and can only be renamed. Typed labels are shown as written in
every language.

**Stock and photo guidance update (2026-11-13).** Newly created Runs freeze
definition version 2 and the updated default stock list. Property overrides
continue to apply. Version 1 and unversioned Runs keep their frozen labels and
`NEEDS_RESTOCK` level. New Runs use `HIGH`, `MEDIUM`, `LOW` and `EMPTY`.
The optional stock quantity is an integer from 0 to 99 on `LOW` or `EMPTY`.
Changing to another level clears that quantity. The manager correction layer
can override the quantity and restore the original on undo. The report and
portal show the effective level and quantity. Configured photo guidance for a
new Run is informational. The existing evidence and review gates still apply.
Definition version and the frozen photo upload policy are independent.

**Shared access (FB01).** Only `Property.cleanerAccess` fields the manager fills
in on purpose (door, gate, lockbox, parking, Wi-Fi, alarm, note), plus the address
and cleaner instructions, are shared, and only when `cleanerAccess.shared` is on.
Internal fields (`keyCodeInfo`, `accessInstructions`, `additionalNotes`) are never
read by the cleaner path. `getMyJobAccess` returns them to the authenticated
cleaner currently on the Job roster, for an ASSIGNED Job from the day before
through the service day (Los Angeles time), and while IN_PROGRESS. Offer-only
recipients, other cleaners, revoked sessions and other organizations are denied.
Nothing is written to push, Inbox, URLs, logs or projections.
**Open decision for the operations manager:** the time window (conservative
default above).

## DEC-051 — Client report presentation and manager-sent delivery

**Context:** the manager asked to "conclude the checklist and generate a report
for my client". The report link existed but showed a long item list, forwarded
the cleaner's notes verbatim and gave no way to send it or know it was sent.
**Decision:**
- The public report leads with a summary (tasks done, photos, supplies to
  restock), an optional manager note, points of attention (cleaner issue notes
  and low/restock supplies) and a photo grid with a full-screen viewer. The
  full task list is one tap away and always printed.
- Presentation lives on the report link
  (`clientReportCapabilities/active.presentation`: `managerNote` ≤ 1000 chars,
  `includeCleanerNotes`, default true). Changing it keeps the same link.
- CleanFlow never sends the report. The manager opens her own WhatsApp
  (`wa.me`, 10-digit numbers treated as US) or email (`mailto:`) with a short
  message in the chosen language, addressed to the client on file, and then
  confirms "mark as sent" (`lastSent {channel, at, byUid}`). Opening an app does
  not count as sent.
- No new Cloud Function: `createClientReport` accepts `presentation` and an
  `update: true` mode for presentation changes and the sent log.
**Not included:** automatic email/SMS delivery (would need a paid provider and
client consent), business branding, link lifetime change (still 7 days).

## DEC-052 — Photo grid, shared viewer and photo counts in the services list

**Context:** the manager had to open checklist photos one at a time (opening one
closed the other) and searched service by service to find one with photos.
**Decision:**
- Manager checklist photos show as a thumbnail grid. A photo loads when its
  tile comes near the screen, at most three at a time, once per visit, and is
  released when the screen closes. No thumbnails are generated or stored.
- One full-screen viewer (`PhotoLightbox`) serves the manager checklist and the
  client report: swipe, arrow keys, counter, neighbours preloaded. Hiding a
  photo from the client report is also available inside the viewer.
- New read-only callable `getJobPhotoCounts` (manager only, ≤100 Jobs per call)
  returns photo counts and checklist status, never photos or paths. The services
  list asks only for in-progress and completed services, reuses completed counts
  for the session, shows a camera count on each row and a "With photos" filter
  over the services already loaded.

## DEC-053 — Cached photo thumbnails for grids

**Context:** grids downloaded each full photo (~300–600 KB, base64 in the
callable) only to show a small tile; a 40-photo checklist cost 15–25 MB per view.
**Decision:** the first grid request for a saved photo builds a ~360 px JPEG
(quality 72, ~20–40 KB) on the server with `jpeg-js` 0.4.4 (pure JS, no
dependencies, CVE-2022-25851 fixed; decode limits set), stores it at
`checklistThumbnails/v1/<sha256(storagePath#generation)>.jpg` and serves the
cached copy afterwards. Full photos load only in the viewer, which shows the
thumbnail blurred until the full photo arrives. Same authorization as the full
photo (manager callable `variant: "thumbnail"`, report `thumb=1`). Non-JPEG
photos fall back to the full file. Works for photos already saved; the cleaner
upload is unchanged. The release tool accepts only dependencies listed in
`reviewedFunctionDependencies` with their exact version.
**Not included:** deleting thumbnails of photos removed during a draft (small
orphan files, manager/report access only through the photo's own checks).

## DEC-054 — Manager layout fits laptop and ultrawide screens

**Context:** the manager pages were capped (Home 1320 px, Services 1240 px,
open Job 1600 px) and anchored to the left beside the navigation, leaving a
large empty band on 3440 px ultrawide and 4K screens. On a 13" MacBook
(about 1440 x 790 in Safari) width was fine, but height pushed the day's
queue below the fold.
**Decision:** CSS only. Pages are centered in the space beside the
navigation. From 1800 px the caps grow (Home 1880, Services 1440, open Job
1840; from 2600 px 2240 / 1560 / 2080) and Home shows three columns:
attention, next 48 hours, recently completed. Between 1100 and 1599 px the
navigation is 224 px wide, and screens up to 940 px tall use tighter spacing
on the page header, counts, blocks and rows. Phones and tablets are unchanged.
**Evidence:** `e2e/definitive-ui/layout.spec.js` captures Home, Services and
the open Job at 1440x790, 1440x840, 1920x1000, 3440x1300 and 3840x2000, light
and dark.

## DEC-055 — Direct server reads for the manager Dashboard

A populated Dashboard can finish its first batch of queries in WebKit and
then wait on later Watch responses. A controlled emulator test reproduced
this with the full SDK. Disabling its fetch streams and using one-shot REST
queries each improved results in small, separate comparison runs.

The Dashboard now uses Firestore Lite from the existing Firebase package.
The same app supplies Firebase Auth and the server applies the existing
Rules. Query filters, per-job limits, cleaner batches and the requirement
to finish all phases before showing the Dashboard are preserved. Each
query needs a current server response. The full SDK still owns manager
membership observation, revocation, writes and other screens.

Bundle the Dashboard reader with the entry JavaScript and initialize it
on first use. WebKit cached a failed post-login module import in the
same document after a transient 503. Bundling makes the reader part of
the existing entry watchdog and asset retention. The transport change
stays confined to Dashboard reads. Use the full synthetic fixture in
WebKit and verify the affected devices before publication.

[Firebase Firestore Lite SDK](https://firebase.google.com/docs/firestore/solutions/firestore-lite)

## DEC-056 — Client portal: one private link per client, manager-released content

**Context.** The design partner's clients are property owners who ask for
the schedule, proof of each cleaning and supplies to restock. Until now the
manager sent one report link per cleaning, valid for seven days.

**Decision.** Each client can have one private, read-only portal link that
the manager creates, copies and turns off from the client's page. The owner
decided on a link without a password and on showing only what the manager
releases.

- The link opens `/portal`. It lists the client's active properties, the
  cleanings scheduled for the next 60 days and, from the last 120 days, the
  reports the manager released.
- A report is released when the manager created its client report and has
  not turned it off. The seven-day life of the report's own link does not
  apply inside the portal. The report keeps the manager's presentation
  choices: her note, whether cleaner notes are included, hidden photos.
- The portal never carries cleaner names, access instructions, prices,
  client contact details or internal notes. The projection is built from an
  allow-list of fields.
- Only the hash of the link is stored. The link is shown to the manager once.
  Creating a new link turns the earlier one off. The link lasts 180 days.
  An archived client's link stops working.
- Two Functions: `clientPortalAccess` (manager callable: get, issue, revoke)
  and `publicClientPortal` (public GET behind `/api/client-portal`). Link
  records live under the client and in `clientPortalTokenLookups`; no browser
  can read them.

Invoices are not part of this version; they depend on the billing work.

**Evidence.** `functions/src/clientPortalService.test.js`, the portal test in
`security/managerAuthorization.test.mjs` (authorization, isolation between
clients, release, replacement, revocation, expiry, leak checks) and the
screen tests under `src/features/client-portal`.

## DEC-057 — Manager corrections are a layer over the cleaner's answers

**Status:** Implemented on `claude/manager-corrects-checklist`, not deployed.

**Context.** A cleaner sometimes answers a checklist item wrongly (for example a
supply marked as missing). The manager needs the client report to be right, and
the record of what the cleaner actually answered must survive.

**Decision.** The callable `correctChecklistAnswer` stores
`managerCorrections.{checklist|inventory}.{itemId} = { answer, byUid, at }` on the
Checklist Run. The cleaner's draft is never rewritten. Manager views show the
corrected answer with the cleaner's original next to it; the client report shows
only the corrected answer. A correction can be undone, and is allowed only on a
Run that was sent for review. Browsers cannot write the field.

**Consequences.** One more Function in Production. Notes and photos are not
correctable through this path; photos keep their own hide-from-report control.

## DEC-058 — Refactor conventions: message parts, ordered CSS partials, lazy Function handlers

**Status:** Implemented on the `refactor/p1-*` branches, not deployed.

**Context.** Three files had grown past what a person or an agent can review in
one diff: `src/i18n/translations.js` (3,246 lines), `src/index.css` (4,831 lines)
and `functions/src/index.js` (2,024 lines). Every feature touched them, so
parallel branches conflicted, and one cold Function instance loaded the code of
all the others.

**Decision.**

- **Messages.** `translations.js` keeps the same API (`TranslationProvider`,
  `useTranslation`, `usePublicTranslation`, `translateInLanguage`). The texts
  live in ordered part files, `src/i18n/messages/NN-name.js`, merged by
  `messages/index.js` in the original order. A fingerprint test
  (`src/i18n/messageCatalog.test.js`) proves that no key or text changed.
- **CSS.** `src/index.css` is a list of `@import` lines over ordered partials in
  `src/styles/legacy/`. The cascade order is frozen first; each split is proven by
  a byte-identical built stylesheet. New feature styles go in the feature's own
  CSS file.
- **Functions.** `functions/src/index.js` keeps every export with its name,
  region, secrets, schedule and trigger path. The bodies live in
  `functions/src/handlers/` and are loaded on first call through `lazyHandler`.
  A snapshot test (`functions/src/exportSurface.test.js`) pins the 61 endpoints,
  and `functions/src/indexImports.test.js` keeps `index.js` from importing
  handler code eagerly.

**Trade-offs.**

- The message parts follow the historical blocks, not clean feature
  boundaries. Re-homing them by feature is optional later.
- The partial names are approximate (`legacy/NN-*`); the proof is the built
  file, not the names.
- The first call on a Function instance pays one extra `import()`. Cold starts
  improve a little, not a lot: the Admin SDK still dominates.

**Rejected.** i18next or react-intl (a rewrite of every call for no user
benefit); lazy-loading languages (makes `translate` asynchronous); CSS Modules,
Tailwind, CSS-in-JS and `@layer` (none can be proven visually identical); one
Functions codebase per group and bundling Functions with esbuild (more deploy
targets or a build step in the deploy path).

**Evidence.** The two tests above, the byte-identical stylesheet check recorded
in each pull request, and `docs/performance/REFACTOR_BASELINE.md`.

## DEC-060 — The app reminds tomorrow's cleaners and asks them to confirm

Date: 2026-12-28

**Context.** The manager sent every reminder by hand the day before, and a sent
message did not say whether the cleaner was coming.

**Decision.** At 08:00 the app reminds each cleaner with a job tomorrow and asks
for an explicit confirmation, per job and schedule revision. The question is under
today's jobs too, and ends when the job starts. The manager gets one notice with
who was reached. WhatsApp stays the manager's own, for those without phone
notifications: the app never sends it.

**Consequences.** The 07:00 summary counts only today's reminders, because the app
sends tomorrow's an hour later. A changed time asks for a new confirmation. The
19:00 reminder counts what is still unconfirmed.

## DEC-061 — A cleaner sees the day she was paid, never the payment record

Date: 2026-12-28

**Context.** Cleaners had to ask the manager whether a service was already paid.
Payment records hold more than that: method, reference, proof and other services.

**Decision.** The server writes only the local payment date (`paidOn`) in the
cleaner's own agenda entry, and only when the payment is `PAID`, is hers and lists
the service. The app shows it beside the amount. Without a payment it says nothing.

**Consequences.** A payment made before this change appears once its service is
saved again. A payment taken back removes the date.

## DEC-062 — The client's document is an invoice that carries the company

Date: 2026-12-28

**Context.** The manager will send the weekly document in place of the invoices she
makes by hand. She asked for her logo on top, and each client pays on a fixed day
of the week. She calls the extra charge "Additional Cleaning Fee". There is no tax.

**Decision.**

- The app calls it *invoice* (*factura* in Spanish). The code keeps *statement*.
- The company's logo, name and how to pay are saved once, in
  `settings/statement`, and go on every invoice. The logo is a small JPEG inside
  the record, prepared in the browser, so it needs no file storage and no server.
- The due date follows the weekday kept with the client, or one date chosen for
  that invoice.
- An extra charge belongs to the Job (`billing.additionalFees`). It raises what the
  client pays and the company's margin, and never the cleaner's pay.

**Consequences.** The document has no number and no record of its own yet, so the
app does not know which services were already on an invoice, nor whether it was
paid. The screen names the services of the chosen dates that are still to happen.

## DEC-063 — A cleaner is asked before the agreed pay changes

Date: 2026-12-28

**Context.** The manager can change the pay of a job after a cleaner accepted it.
The agreed amount stays, and until now the only way to change it was an adjustment
the cleaner found out about later. The manager wants the app to ask first.

**Decision.** From the job, the manager asks the cleaner to accept the new fixed
amount. The cleaner answers in the app. Only accepting changes the pay, and the
history says that the cleaner accepted.

**Consequences.** While there is no answer, or with a no, the agreed amount is what
is paid. A new question, taking it back or a direct adjustment closes the pending
one. Hourly pay and paid cleaners are out. The direct adjustment stays for whoever
does not use the app.

## DEC-064 — Supplies are asked only in guest turnovers

Date: 2026-12-28

**Context.** Every checklist asked about 15 supplies. The manager pointed out that a
move-in, a deep clean or a touch-up does not leave the house ready for the next
guests, so nobody restocks it.

**Decision.** A new checklist of any type other than `STANDARD` has no
`inventoryItems` and none of the three restock lines. A line the manager reworded for
that house stays. A service without a type counts as `STANDARD`.

**Consequences.** Supplies added for one house are also left out of its other service
types. A blank draft follows the rule; a checklist with any answer or photo never
changes. The manager's review and the client's report leave out the restock number
when there is nothing to count.

## DEC-065 — A cleaner cannot take time off on a day she already has a service

Date: 2026-12-28

**Context.** The form warned about the service and saved the day off anyway, so a
service could stay with someone who would not come.

**Decision.** The server refuses it, and the cleaner talks to the manager, who can
save the period and take her off the service. A start time says nothing about how long
a service lasts, so part of a day counts as the day.

**Consequences.** Blocks saved before this stay. The manager's own form never refuses.

## DEC-066 — An invitation stays open until the service day is over

Date: 2026-12-31

**Context.** Every offer ended seven days after it was sent, a prototype default. Services
are often offered weeks ahead, so an invitation could end long before its service. It then
left the cleaner's app, and the manager could neither revive it nor invite her again.

**Decision.** An unanswered offer ends when the service day is over, and never before the
date saved with it (sent + seven days), because some services are recorded after the fact.
`functions/src/offerDeadline.js` is the only place that decides; the Functions and the
manager's screen use it, and `offerStillOpen` in `firestore.rules` gives the same answer.
The deadline is read from the Job, so it follows a new date without touching the offers.

**Consequences.** Offers sent before this rule are open again while their service is ahead;
a cleaner's app shows them after the next write to that Job. An offer somebody else took shows that in the other cleaners' apps for a week after
it was taken, not until the service. A manager who no longer wants an answer withdraws the
offer. A private replacement offer keeps its seven days, because it holds the spot.

## DEC-067 — The manager can remind whoever has not answered an offer

Date: 2026-12-31
Status: Proposed, not released

**Context.** An invitation can now stay open for weeks (DEC-066), so it is easy to forget.
Asking again meant writing to each cleaner outside the app.

**Decision.** While a first-to-accept Job has unanswered invitations, its Offers section
shows one button, "Remind who hasn't answered". The server chooses who receives it: her
invitation is open and unanswered, nothing about it was sent to her in the last 20 hours and
she is not away when the service starts (the same rule the manager sees when picking
cleaners). The `OFFER_REMINDER` notice and the offer's `remindedAt` are one write, so two
taps are one reminder. The manager is told who has no notification on the phone.

**Consequences.** Nothing is sent by itself; a reminder exists only when a manager taps the
button. The notice has no amount, address or name of another cleaner. An installed app from
before this version shows the general "check your notifications" sentence on the lock screen.
