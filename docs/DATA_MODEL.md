# CleanFlow — Domain Model

This document describes CleanFlow's conceptual business domain. It is
provider-agnostic: the concepts and invariants come first; Firestore paths,
indexes, and service APIs are implementation decisions.

Labels in this document distinguish **CURRENT** implementation behavior from
**VALIDATED REQUIREMENT** and **PLANNED** domain evolution.

## Core distinctions

These entities remain separate:

- **Organization** — one operating business using CleanFlow.
- **Client** — the customer that engages and pays the Organization.
- **Property** — a service location with reusable operational defaults.
- **Reservation** — an external or manual guest-stay/intake record.
- **Cleaning Job (Job)** — the operational aggregate for one service event.
- **Offer** — an invitation to one Cleaner, including their response.
- **Assignment** — the recorded responsibility of one Cleaner to perform work
  on a Job.
- **Cleaner / Worker** — a person eligible for operational assignments.
- **Issue** — an operational exception separate from Job lifecycle.
- **Invoice / Client Payment** — money owed by or received from a Client.
- **Cleaner Payout** — money paid or owed to a Cleaner for approved work.

A Reservation can create or alter the need for a Job, but Reservation and Job
do not share a lifecycle. An Offer can lead to an Assignment, but interest is
never assignment by itself.

## Organization and roles

An Organization represents one operating business. Records should remain
organization-aware so CleanFlow can evolve from the initial design-partner focus
without treating it as a permanent single tenant.

Potential roles include owner/admin, manager, supervisor, and cleaner. The
exact authorization model remains **PLANNED**; authentication identity and a
business profile may remain separate.

## Client

A Client is the business/customer responsible for service payment.

Conceptual fields include:

- identity and Organization relationship;
- name and permitted contact metadata;
- billing preferences and invoice schedule;
- active/status information.

New Jobs should eventually retain canonical `clientId` where available, plus a
historical client-name snapshot for display. **CURRENT:** legacy Properties and
Jobs can still be name-based; migration must preserve them safely.

## Property

A Property is a physical service location with reusable defaults. It may have:

- Client relationship;
- name/address as authorized operational data;
- access, parking, and supply information;
- checklist and reference-photo configuration;
- default client pricing and cleaner-compensation guidance;
- operational notes and active status.

Property defaults populate a new Job but must not rewrite historical Job
snapshots. Sensitive access information requires stronger authorization than
ordinary operational data.

**CURRENT pilot fields:** optional `keyCodeInfo` and `accessInstructions` are
manager-only Property data. Do not copy them into cleaner-facing projections or
checklist snapshots by default.

`cleanerAccessPhotos` is an optional, server-owned Property array with up to
eight entries. Each entry has `id`, `caption`, `sizeBytes`, `width`, `height`,
`createdAt` (Firestore Timestamp), and `createdByUid`. Functions create the
random ID, encode a metadata-free JPEG, and save it under the Property's
private `accessPhotos` Storage prefix before committing the entry. The array
order is the order the cleaner sees. A manager changes a caption or the order
through the same upload callable, called without image data; only `caption` and
the entry's place change. Managers
list metadata through their existing Property access. A cleaner's authenticated
Job access projection contains only the IDs and captions when access is available.
Both roles retrieve bytes through authenticated callables. Agenda, notifications,
and client reports exclude the photos and their metadata.

**Phase 2 checklist foundation:** `checklistSettings` is optional. When absent,
the current versioned global default definition applies. Its allowlisted
cleaner-facing fields are additional checklist items, inventory item additions
or overrides, required photo types, and cleaner instructions. A Checklist Run
must store a resolved definition and configuration snapshot; it must never read
later Property changes when rendering a historical Run or a cleaner-facing
projection. **Phase 3:** the manager-authorized creator writes a single initial
`DRAFT` Run beneath its Job. It uses a stable Run ID so retries return the same
Run rather than silently overwriting or creating duplicates.

**Phase 5D.1 pilot evidence:** the frozen `living-belongings` item may have
one server-owned evidence record beneath the Run. It contains the requirement
ID, content type, byte size, creation timestamp, content hash, and private
Storage reference; only safe display metadata is projected to the cleaner or
manager. The image bytes remain private in Storage and are retrieved through a
revalidated capability or active-manager server path, never a persisted URL.

## Reservation

A Reservation represents a guest stay or booking received from an external
provider or manual intake.

Conceptual fields include Organization, Client, and Property references;
provider/source reference; check-in/check-out; guest count; cancellation and
sync metadata.

Provider-specific statuses must not be copied into the Job lifecycle.

## Cleaning Job

A Job is the operational aggregate for one cleaning/turnover event. It owns
schedule, operational lifecycle, Job-effective snapshots, Offer/Assignment
relationships, issues, evidence, and client-billing eligibility.

Conceptual fields include:

- identity, Organization, Client, Property, and optional Reservation reference;
- property/client snapshots and optional `guestName`;
- optional `serviceType` (missing means `STANDARD`), frozen in the initial
  Checklist Run when created. See [Service types V1](SERVICE_TYPES_V1.md);
- scheduled date/time, timezone, monotonic `scheduleRevision`, and Job-scoped
  schedule audit history;
- optional `repeat`: which repetition the Job belongs to (`seriesId`, the id of its first
  Job) and the rule (`frequency`, `weekdays`, and `weekOfMonth` when monthly). The last
  Job created also holds `endsOn`, which is how the manager is reminded in time. There
  is no parent record: each Job stays independent. See
  [Services that repeat](WORKFLOWS.md#services-that-repeat);
- optional `noticeGroup`: written with every Job that one manager action changes, so a
  cleaner gets one Inbox notice for all of them (`counts.{cleanerId}` is how many Jobs
  the notice is about, and 0 where another Job tells her);
- `checklistContextRevision`: a monotonic cleaner-capability invalidation value;
- overall operational status;
- Job-effective instructions, checklist/evidence references, and notes;
- client pricing model and resolved client charge;
- assignment summary suitable for manager queries;
- client-invoice linkage when invoiced;
- actual start, completion, and audit timestamps; optional review data only
  when a later workflow requires it.

### Job lifecycle

**CURRENT legacy implementation:**

```text
UNASSIGNED → OFFERED → ASSIGNED → IN_PROGRESS → COMPLETED
```

**VALIDATED REQUIREMENT / PLANNED evolution:** the Job is not a proxy for any
one Cleaner's work. Aggregate state must remain distinct from per-Cleaner
execution. `WAITING_FOR_QA` is an optional future review concept, not the
normal design-partner pilot completion gate.

**Required team size is on PRODUCT HOLD:** `b4b35bf` and its model/tests are
preserved on `hold/required-cleaner-count-2026-09-27`, not in deployable main
or production. See [DEC-039](DECISIONS.md#dec-039--enforce-a-bounded-required-cleaner-count-per-job).

**Phase 5A checklist foundation:** missing `checklistContextRevision` means
legacy revision `0`. Context-changing Job or Assignment mutations advance it
atomically and never reset it, so a future cleaner capability cannot remain
valid for an earlier Property, schedule, roster, archive state, or eligibility
context. This is not a schedule-history replacement and does not change the
current Job lifecycle.

## Cleaner Assignment

An Assignment represents one Cleaner's operational and financial participation
in one Job. Most Jobs will have one active Assignment; a Job may have multiple
for exceptional heavier or specialist work.

Conceptual fields include:

- Job, Organization, and Cleaner references;
- cleaner-name snapshot and optional source Offer reference;
- optional `cleanerAcknowledgedAt` server timestamp and
  `cleanerAcknowledgedOfferId`, written by the public Offer Function when
  that exact interested Offer produced the current active Assignment. In the
  Issue #86 candidate the automatic assignment transaction sets both fields
  during authenticated acceptance;
- per-Cleaner execution/timing and future lifecycle timestamps;
- fixed or hourly compensation configuration;
- worked hours and manager-approved hours;
- calculated amount, optional override, and immutable approved payable amount;
- payout status/linkage;
- minimal Job/schedule projections when needed for worker-history or payout
  queries.

### Assignment execution

**CURRENT v0 acknowledgment:** these optional fields are operational
information only. They do not identify the link holder, change Offer/Job/
Assignment execution status, affect payment, or gate start/completion. An
acknowledgment is valid only for the Assignment's current `sourceOfferId`;
replacement Assignments do not inherit it.

Per-Cleaner starts, finishes, and work duration are validated needs for team
Jobs. Exact submission/approval states are future design work; they must not
create a mandatory normal QA gate. A future explicit removal/reassignment state
may be needed, but is an **OPEN QUESTION**, not a current lifecycle rule.

## Offers

An Offer represents an invitation to one Cleaner. Its response is private from
other cleaners.

Conceptual statuses:

- pending;
- interested;
- declined;
- expired;
- withdrawn.

In manual distribution the Cleaner expresses interest and the manager creates
one or more Assignments. In the Issue #86 candidate an explicitly opted-in
`FIRST_ACCEPT_WINS` batch adds `ACCEPTED` for its winning Offer and `REVOKED`
for manager withdrawal. Job-level claim and close metadata are authoritative.
An unavailable competitor state is derived for the recipient without rewriting
their response. See [the persisted contract](FIRST_ACCEPT_WINS_V1.md).

**Manual spots (DEC-049):** an Assignment-aware Job may carry
`requiredCleanerCount` (1–10, missing = 1). Once the roster reaches it, other
manual Offers are unavailable to their recipients without rewriting their
response. A manager decision on one Offer is stored as `managerDecision`
(`NOT_SELECTED` or `WITHDRAWN`) with `managerDecisionAt` and
`managerDecisionByUid`; reopening keeps the previous decision in
`previousManagerDecision`, `previousManagerDecisionAt` and
`previousManagerDecisionByUid`.

Managers can change the spot count of an assignment-aware, unpaid service before
work starts. The assigned roster is the lower bound. For automatic distribution,
`setJobCleanerSpots` changes the Job count and batch capacity atomically.
Filling the final opening sets the Job's existing close marker, which makes
remaining pending invitations show as taken. Increasing capacity reopens eligible
pending invitations and permits new recipients. The batch records the manager UID
and the checklist context revision at reopening. Its opening revision continues
to identify the original invitations. An older single-slot automatic batch gains
versioned invitation references when its manager first changes its capacity.

The estimated individual share of a frozen house total uses the current planned
spot count. The final active team determines settlement when work begins.
Fixed personal agreements and hourly rates retain their original terms. A Job
with a recorded payment keeps its original spot plan and payout receipts.

An Offer may carry only the safe proposed compensation relevant to its
recipient. That proposed amount is not an Assignment payout or a record of
payment. It must not expose client charges, profit, other cleaner compensation,
internal notes, or competing Offers.

**CURRENT offer-link behavior:** `offeredCompensation` is an optional per-Offer
amount snapshot, confirmed by the manager when creating or replacing that
cleaner's public link. Later Job or Property price edits do not rewrite it. A
blank value stays unset and is shown as “Amount not set / To be agreed”; it is
not zero and is not a record of payment. Versionless/schema-v1 legacy Offers
without a snapshot may retain the existing single-cleaner Job `cleanerPayout`
fallback. An Assignment-aware Job's Job-level payout is never inferred as each
cleaner's offered amount.

## Pricing, hours, and compensation

Properties may define `serviceRates` keyed by service type. Each entry may
contain a `client` and a `cleaner` rate, independently. A rate stores
`mode` (`FIXED` or `HOURLY`) and integer USD `amountCents`. A cleaner rate
may also specify `byCleanerCount`, keyed by team size. A matching value is
the amount for **each cleaner**, in the same mode as the base rate. A missing
team-size entry uses the base. A missing side means its price needs review.
Empty service rows are omitted. Only a missing `STANDARD` row falls back to
`defaultClientPrice` and `defaultCleanerPrice`, which remain dollar amounts.

A fixed cleaner base rate and the legacy dollar fields `defaultCleanerPrice`
and `cleanerPayout` represent the total for the house. Divide that total in
whole cents across the team and give the entire remainder to its first slot.
A matching fixed `byCleanerCount` rate is already per cleaner. A Job may
freeze that rate in `pay: { mode: "FIXED", perCleanerCents }`. This marker
takes precedence over the legacy total. Hourly rates apply to each person's
work. The client charge is independent of the size and order of the team.

Property rates supply defaults when selecting a service. A stored Job owns
its recorded price, even if it is missing. Later changes to Property rates
never fill in or recalculate recorded Jobs, Offers or Payouts. A known hourly
rate is distinct from an approved amount for the work.

Job creation and service-type changes on a saved Job copy the selected
Property rates. Fixed snapshots use `clientPrice` and `cleanerPayout`
in dollars. An hourly side uses `billing.mode` and `billing.hourlyRateCents`
for the client or `pay.mode` and `pay.rateCents` for the cleaner. The manager
can edit the Job snapshot after worked time approval. Before payout,
the standard editor updates prices and recalculates approved, unpaid
Assignment pay that uses the Job's cleaner rate. Issued Offer terms and
Assignment pay snapshots remain the basis for agreed pay. After any payout,
a manager changes the client price with a reason through the correction action.
Cleaner pay can still be updated for an unpaid Assignment that uses Job rates.
Service-type changes can copy Property rates for eligible sides of the Job.
For a Property with no service table, switching the type in the
legacy creation form keeps amounts already entered and prompts for review.

An hourly Offer stores the recipient's own `offeredPay` with `mode: "HOURLY"`
and `rateCents`. A later Job edit leaves the issued Offer intact. The
authenticated cleaner agenda and the manual public offer use this snapshot.
Automatic public invitations continue to direct the cleaner to the Hub.

A completed service awaiting hours appears for review in weekly close and
payouts. Neither its hourly rate nor a stale fixed amount contributes to a
financial subtotal. Client-approved time is independent of each cleaner's
payable time. The fixed team payout and the eligibility of single-cleaner
legacy Jobs follow the existing payout model.

### Fixed offers and individual payout evidence

New fixed offers store the individual base amount in `offeredCompensation`.
When there is a fractional-cent remainder after division, the first assigned
slot receives that remainder. House-rate offers retain their original split
terms internally. The public offer and the Hub expose only the recipient's
terms. Rotating a link leaves a recorded agreement intact. Team-size rates
selected from a Property become individual Job prices. Changing only the
number of slots preserves that agreement, while a house total is divided
among the new number of slots.

For team Jobs, `payoutIdsByCleaner` links each paid cleaner to her own
receipt. New receipts freeze each Job's individual amount in
`jobAmountsCents`. The payment transaction checks the selected roster
member's entitlement and prior receipt before writing either document.
Legacy receipts and single-cleaner Job markers retain their original meaning.
The weekly close reconciles per-cleaner proof with the Job; one member's
receipt covers only her share. Upcoming offers, registered payments and
historical Jobs do not require a backfill.

### Client pricing

A Job may be priced as:

- **FIXED** — predetermined client charge;
- **HOURLY** — rate multiplied by manager-approved client-billable hours;
- **OVERRIDE** — explicit manager-approved final charge when required.

### Cleaner compensation

Each Assignment may independently be:

- fixed compensation;
- hourly compensation using approved payable hours;
- manually overridden by a manager with an audit reason.

Client-billable hours and cleaner-payable hours are separate concepts. The
model must not assume that elapsed Job time, total team labor, or client billing
hours are interchangeable.

The resolved payable amount should become historically stable once approved.
Money representation, rounding, and currency policy remain implementation
details that require an explicit decision before financial migration.

## Evidence and issues

Checklists, photos, and reference information are Job-level operational
evidence in the normal cleaning flow; multiple Cleaners do not normally submit
duplicate evidence. A manager is not required to approve that evidence before
normal completion. An Issue remains independent from lifecycle and may be a
rare post-completion callback/correction trigger in a future explicit flow.

**CURRENT Phase 5D.1:** the initial pilot supports exactly one required image
for the frozen under-bed/furniture requirement while its Checklist Run is
`DRAFT`. `READY_FOR_REVIEW` is read-only and requires that evidence record; it
does not change Job or Assignment lifecycle. Additional photo types, galleries,
and client delivery remain separate future work.

**Issue #81 local candidate (not deployed):** newly created Runs freeze
`evidencePolicy.version = 2`, with initially 20 photos / 50 MiB. Server-owned
`evidenceState`, `evidenceContent` and `evidenceRemovals` children reserve quota,
deduplicate content and record DRAFT-only removals. Safe evidence entries use
opaque IDs; private Storage attempts and content hashes are not public fields.
The required single-photo alias remains compatible. Policy-absent historical
Runs are not migrated. See `MULTI_PHOTO_CHECKLIST_V1_CANDIDATE.md`.

**Deployed pilot follow-up (2026-09-29):** an optional initial
`DRAFT` Run may become terminal `ABANDONED` through one manager-authorized
transaction that also revokes its active cleaner capability and completes its
eligible Job. The Run retains `abandonedAt`, `abandonedByUid`, and a fixed
`abandonReason`; its frozen definition, draft answers, evidence, mutation
receipts, and Job history are preserved. `READY_FOR_REVIEW` cannot use this
path.

## Scheduling and reschedule history

Frequent schedule changes are a validated workflow. The current bounded
implementation on the isolated `feature/audited-job-reschedule-2026-09-25`
branch (not merged or deployed) records each actual change atomically with the
Job under `jobs/{jobId}/scheduleHistory/{scheduleRevision}`. Missing Job
revisions mean `0`. The history entry contains:

- previous and new scheduled date/time (`null` when the optional time is blank);
- the monotonically increasing schedule revision;
- manager actor UID and server timestamp.

The same transaction updates the Job's current schedule, `scheduleRevision`,
and `checklistContextRevision`. It preserves Offers, Assignments, and unrelated
Job fields. Browser clients cannot directly change scheduled date/time or
`scheduleRevision`; the manager-authorized server callable is the write path.
The schedule-history subcollection is server-written and has no client write
permission.

Only non-archived `UNASSIGNED`, `OFFERED`, and `ASSIGNED` Jobs may be changed.
If work on the initial Checklist Run has started, schedule editing is blocked
and its frozen Job snapshot is not rewritten. An untouched `DRAFT` Run does not
block it: the copied date and time are updated in the same transaction. The
context revision also advances, so an already issued capability is stale.

Issue #58 adds a server-owned Job `scheduleConfirmation` with the current
revision and one decision per active cleaner. Each decision is bound to the
Assignment observed at reschedule time, or to the correctly scoped singular
legacy roster. The child receipt under the matching schedule revision
records the terminal decision. Confirmation changes only the decision.
Decline records the removal audit, advances checklist context and frees the
vacancy without rewriting the original dates or reopening a closed batch.
Stale and repeated responses do not create a second Assignment change.
A manager-issued manual replacement is recorded separately from the old batch.

## Cleaner account and agenda projection

A Cleaner may be linked to one
Firebase Auth account through a server-written `members/{uid}` document with
`role: "CLEANER"`, `cleanerId` and `active`. Linking uses a manager-issued,
single-use access code stored only as a hash (`cleanerAccessCodes/{hash}`);
revocation sets `active: false`. Server-only `cleanerHubAccess/{cleanerId}` holds
the manager-visible link status.

A completed `ASSIGNED` entry may carry `paidOn`, the local day (YYYY-MM-DD) its own
cleaner was paid (DEC-061). No other payment detail leaves the manager's side.

`cleanerAgenda/{cleanerId}__{jobId}` is a derived read model, never a source of
truth. Functions derive each entry from the Job, its active Assignments, its Offers
and the linked Property in the same organization. Access requires a current
cleaner membership in that organization for the projected `cleanerId`.

For an active Offer or rostered Assignment, the Nov 19 candidate includes
service type, Property address, Job notes and the recipient's offered amount.
An Assignment uses the active Assignment's source Offer. A legacy singular Job
uses the assigned cleaner's interested Offer and may fall back to
`cleanerPayout` if the snapshot is missing. A closed invitation retains only
its own amount snapshot. Job notes stay in the authenticated agenda.

`kind: "CHANGE"` notices record assignments, schedule changes and removals.
Removed and cancelled agenda notices omit the Job ID. The cleaner's Inbox can
identify a removed service by its previous property display name, date and
start time. See [CLEANER_HUB_V1.md](CLEANER_HUB_V1.md).

## Cleaner availability and preferences

Cleaner records may hold manager-maintained availability/preferences, capability
metadata, language, and limited internal operational notes. They must not become
an excessive personal-data profile.

Automatic matching, ranking, or recommendations are **PLANNED** only after
eligibility rules, scheduling policy, and authorization boundaries are proven.

## Financial entities

### Cleaner Payout

A Cleaner Payout records money paid or owed to a Cleaner for approved
Assignments. It is separate from client invoicing and client payment.

**CURRENT legacy implementation:** payout records group completed,
single-cleaner Jobs and mark the Job with payout linkage to avoid duplicate
payment.

**PLANNED:** payouts become Assignment-aware so one Job can contribute payable
work to more than one Cleaner while each Assignment can be paid exactly once.
Payment proof remains optional evidence, not payment processing.

### Invoice

An Invoice is a financial aggregate representing money owed by a Client. It may
contain multiple Job line items and has its own delivery state.

### Client Payment / Reconciliation

Client payment records represent received money and reconciliation to invoices.
Invoice delivery and payment state remain separate: a sent invoice can be
unpaid, and a received transfer may require reconciliation.

## Historical snapshots and migration

Historical correctness is more important than silently normalizing old records.
Canonical IDs and current live names can improve navigation/display, while
snapshots preserve what was operationally or financially true at the time.

**CURRENT legacy fields** such as `assignedCleanerId`, `assignedCleanerName`,
`cleanerPayout`, `payoutId`, and `payoutPaidAt` remain readable during an
additive migration. New Assignment-based behavior must provide safe fallbacks
for records that do not yet have Assignment entities.

**Phase 0 compatibility marker:** a versionless or invalid `schemaVersion`
remains a legacy Job (`0`). Newly manager-created Jobs write
`schemaVersion: 1` while preserving the current singular-cleaner fields and
lifecycle. The marker is additive: reading a legacy Job must never backfill it
or enable planned Assignment, pricing, payout, invoice, QA, or rescheduling
behavior.

## Record provenance

Records carry additive `dataProvenance` metadata: `REAL` for manager-created
operational records, `DEMO` for explicit Dev Center or fixture records, and
`UNKNOWN` for legacy or malformed records. Reads normalize old `demoSeed` and
`fixture` markers to `DEMO`; unmarked records are never inferred to be real.
An explicit manager classification is authoritative over older demo markers and
records `provenanceUpdatedAt` plus `provenanceUpdatedBy`. This is descriptive
metadata only, not authorization or lifecycle state. No bulk migration or
write-back is required for existing records. Lists label only `DEMO` and
`UNKNOWN` records because `REAL` is the norm; the record source review still
shows every value. Weekly close counts only `REAL` Jobs, and the cleaner agenda
leaves out `DEMO` Jobs.

## Relationship overview

```text
Organization
 ├─ Clients
 │   └─ Properties
 │       ├─ Reservations
 │       └─ Jobs
 ├─ Cleaners
 └─ Financial records
     ├─ Invoices / Client Payments
     └─ Cleaner Payouts

Job
 ├─ Offers
 ├─ Assignments
 ├─ Issues
 ├─ Checklist Runs
 ├─ Photos / Attachments
 ├─ Schedule-change history
 └─ Activity / Audit Events
```

## Persistence and privacy principles

Do not mechanically translate this diagram into one persistence layout. Storage
design must consider required queries, authorization, cost, lifecycle,
historical accuracy, indexes, and migration flexibility.

Intentional denormalization is acceptable when it improves queryability or
preserves historical snapshots, but the authoritative source and update rules
must be explicit.

Public-repository examples and fixtures must be fictitious. Public/cleaner
payloads must be minimized and must never expose unrelated financial,
operational, or private property information.


## Notification Inbox and push evidence (Issue #85 candidate)

Server-confirmed events create recipient-scoped Inbox items independently of
push. Read and first authorized open receipts belong to an account. A device
registration belongs to one active session and installation. Its token and
binding are server-only. Provider attempts have a distinct receipt and an
unknown state when acceptance cannot be established. See the
[notification model](NOTIFICATIONS_V1_85.md).


## Cleaner unavailability

An organization stores each block in `cleanerUnavailability/{blockId}`. The
document contains only `organizationId`, `cleanerId`, `startDate`, `endDate`,
`createdBy` (`CLEANER` or `MANAGER`) and `createdAt`. A timed block also has
`startTime` and `endTime`. Dates are local calendar days, both inclusive.
Times use 24-hour local time and are available for single-day blocks.

The authenticated cleaner can list and maintain her own current and future
blocks. Active organization managers can read them and use the manager
callables to maintain them on a cleaner’s behalf. The server serializes
changes for a cleaner using `cleanerUnavailabilityState/{cleanerId}`. This
internal document records the last change time and is inaccessible from browsers.
Identical periods share a block. Limits are 366 calendar days per block
and 30 current or future blocks per cleaner. A block never changes an existing
assignment or offer. A cleaner cannot save one on a day of her `ASSIGNED` agenda
entries; the manager can.

### Approved hourly work

An active Assignment can store server-owned `reportedWork` (submitted and
rounded minutes, optional clock times, and a server timestamp), `approvedWork`
(rounded minutes, manager UID and server timestamp), and `payoutCents`.
The cleaner app sends the start and finish she types as `start` and `end`
("HH:MM", service time); a finish earlier than the start ends the next day.
Older app versions send a total in `minutes`, which the server still accepts.
The cleaner agenda copies the clock times as `workedTime.reportedStart` and
`workedTime.reportedEnd`.
A cleaner submits once. Repeating the same submission returns the original
rounded minutes. Reports created before submitted minutes were stored are
compared by rounded minutes. The manager may adjust the duration during or
after approval, until that cleaner is paid. Removing an unpaid approval
retains the submission and clears the approval, payout amount, and any
derived client total.

The server maintains `approvedAssignments` on the Job, keyed by Assignment
ID. An hourly Job gets `billing.hours` with source `APPROVED_ASSIGNMENTS` when
all people on its roster have approved time. Its minutes sum each cleaner's
approved time. The total records the roster and Assignment IDs so it can be
invalidated when the roster changes. A rounded zero is a valid approval.

Separately, `jobs/{jobId}/workActivity/{cleanerId}` is a background record
the server writes while that cleaner saves a checklist answer, saves a
checklist photo, or sends the checklist: `firstActionAt`,
`firstActionSource` (`CHECKLIST_ANSWER`, `CHECKLIST_PHOTO`, or
`CHECKLIST_SENT`), `firstPhotoAt` (the first saved photo), `lastActionAt`
(moved at most every 5 minutes), and `checklistSentAt` (the first send).
Photo times are when the server saved the photo, not when the camera took it:
the app removes photo metadata, and an upload can wait for a connection. All times are server time. Only active
managers can read it, and no client can write it. It is shown next to the
reported hours for comparison and is not used for pay. It is not an arrival
time, and no trigger listens to it.

A correction creates a manager-readable, server-written record under
`jobs/{jobId}/corrections/{correctionId}` in the same transaction. The
`kind` is `CLIENT_PRICE`, `WORKED_TIME`, `APPROVAL_REMOVED`, or `CLEANER_PAY`.
Every record stores `before`, `after`, `reason`, `byUid`, `at`, and
`afterPayout`. The Assignment-specific snapshots contain the Assignment ID.
A paid Assignment retains its approval, recorded amount, and receipt.

## Visit confirmations

A Job stores `visitConfirmations[cleanerId] = { confirmedAt, scheduleRevision }`,
written only by `confirmMyVisit`. It counts while the revision is the Job's
current one, so a new time asks again. The cleaner agenda carries only that
cleaner's own answer, as `visitConfirmed`.

The morning reminder writes the same `cleanerReminders[cleanerId]` as the
manager's own, with `automatic: true` and `byUid: null`, only when a device
accepted it. It uses two Inbox types:

- `VISIT_TOMORROW`, for the cleaner: one per day, whatever the number of jobs.
  It opens the schedule (`SCHEDULE`).
- `CLEANERS_REMINDED`, for the manager: `reached`, `notReached` and up to five
  names of who has no phone notification. It opens the dashboard.

## Pay questions

When the manager wants to change a fixed amount a cleaner already accepted, the
app asks the cleaner first (DEC-063). The active assignment keeps the latest
question in `payProposal`, written only by the server:

- `proposalId`, `amountCents` (new), `fromCents` (agreed), `byUid`, `askedAt`;
- `state`: `PENDING`, `ACCEPTED` or `DECLINED`, and `answeredAt` with the answer.

The cleaner's agenda entry carries the ID and both amounts only while the
question is pending, the cleaner is unpaid and `fromCents` is still what this
cleaner earns: a new team size can change a shared house price. Accepting writes `payAdjustment`
and a `PAY_ADJUSTMENT` correction, both with `acceptedByCleaner: true`. From then
on that is the agreed amount, and the manager can ask again if the job pays another.

It uses three Inbox types: `PAY_QUESTION` for the cleaner, `PAY_ACCEPTED` and
`PAY_DECLINED` for the manager. No notice or phone notification carries an amount.
