# CleanFlow — Operational Workflows

These workflows describe validated product semantics and planned evolution.
They are not a claim that every workflow is already implemented.

## Status legend

- **CURRENT** — behavior present in the prototype today.
- **VALIDATED REQUIREMENT** — confirmed operational need.
- **PLANNED** — intended workflow that requires design and implementation.
- **OPEN QUESTION** — behavior deliberately not invented yet.

## Reservation versus cleaning work

A Reservation records a guest stay from a provider or manual intake. A Cleaning
Job records operational work: scheduling, Offers, Assignments, execution,
evidence, and completion.

A reservation date change or cancellation may require a manager to reconcile a
related Job. It does not automatically impose an external status on the Job.

## Pasting a schedule

**CURRENT** — a manager can turn a message, a copied table or a list of notes into
cleaning Jobs with "Paste schedule", from the Services list or the new-service form.

1. The text is read on the device, line by line: house, day, start time, service type,
   team size and guest name. It is never stored or sent. Access codes, phone numbers
   and amounts are ignored, and the text never goes into the Job, because cleaners can
   read a Job's notes. "Tomorrow" counts from the day the text was pasted, also when the
   manager finishes it on another day; a text changed on two days asks which day it is.
2. Every service found is compared with the schedule of those days. A house that already
   has a live service on that day is shown as already scheduled and is not offered again.
3. Only what is clear starts marked: a list or table line with a house and a day, or a
   sentence that asks to clean that house. These wait for the manager: an unknown or
   ambiguous house, a missing or ambiguous day, a request to cancel or move, a sentence
   that may be about something else (a payment, another visit, a price question), a past
   day, and a day whose service was deleted before.
4. The manager corrects any field and creates the marked services. Each is an ordinary
   unassigned Job with the house's own prices, exactly as the new-service form saves it.
   The schedule is read again right before; if it cannot be read, nothing is created.
   No cleaner is notified. Choosing the cleaners is the next step.
5. Undo archives the services just created, while none of them has involved a cleaner.
   The schedule is read again right before, because a cleaner may have been chosen on
   another device; then nothing is undone and each service can be opened instead.

The reading rules are code, not an AI model: the same text always gives the same result
and nothing leaves the device. They can misread a message, so the review is the control.
It does not assign cleaners, move or cancel existing Jobs, or create houses.

## Services that repeat

**CURRENT** — a manager can create every service of a client that comes back each week,
every two, three or four weeks, or once a month, up to 60 services at a time.

1. In the new-service form she chooses how often and until when. The days are listed, and
   a tap takes one out. A day on which the house already has a service starts out. All of
   them are created in one transaction, or none is. The guest name goes only on the first.
2. Each one is an ordinary Job: moving, changing or deleting one leaves the others alone.
   "Every four weeks" is 13 services a year and "once a month" is 12 ("the 1st Friday"),
   so both exist.
3. The page of any of its services has a "Repeats" section. There she can put the same
   cleaner on the next ones, create more dates, or stop. A service that does not repeat
   can start a repetition there, and serves as the model for the new ones.
4. The same cleaner joins the next services through `assignCleanerToRepeat`, all or none.
   Her days off start out, and a day on which she has another service says so. She gets
   one notice ("7 services confirmed"), not seven, and one when they are cancelled together.
5. Stopping archives the next services, with one reason, except the ones the manager
   takes out. It can also just end, and leave its services as they are.
6. A repetition that ends within two weeks, or ended up to two weeks ago, shows on Home
   and in that section, so a client is not forgotten when the dates run out.
7. While nobody is on it, a repetition is one decision, so Home shows one card for it: its
   next service, and how many wait for a cleaner. A service of today or tomorrow, one that
   was already offered and one of a past day keep their own card.

It does not create services by itself, change the time or the price of the next ones, or
replace a cleaner across the repetition.

## Pasting a list of properties

**CURRENT** — a manager can register many Properties and their Clients at once with
"Paste list", from the Properties list or the new-property form. It is meant for the
first day of a company, and for a Client who hands over several houses.

1. The list is read on the device: rows copied from a spreadsheet, a file exported by
   another app, "label: value" text, or one property per line with or without the
   Client's name above. The titles say what each column is, in English, Portuguese or
   Spanish; without titles, its content does. "Columns" shows what was understood, and
   the manager changes it there. The text is never stored or sent.
2. Every property is compared with the registered ones. The same name at the same
   address, or for the same Client, is already registered and is not offered again.
   The same address under another name, the same name elsewhere and a repeated row are
   shown unmarked, to be checked.
3. A Client is matched by name. A name that is not registered yet becomes a new Client,
   once, with the phone and e-mail of the list. Properties without a Client ask one
   question for all of them. A registered Client keeps the contacts saved before.
4. Amounts come only from a column that says so. An hourly rate or an amount that is
   not clear is left out, and the row says it. Codes and keys go to the manager-only
   field of the Property; the review says they will be saved and does not show them.
5. The manager corrects any row and adds the marked ones. Each is an ordinary Property
   and Client, saved as their own forms save them. Nothing is added while the registered
   Properties or Clients cannot be read. Adding goes on if the manager opens another
   screen, and coming back shows its progress.
6. Undo archives the Properties just added and then the Clients added with them. If one
   could not be archived, the screen names it.

As with the schedule, the reading rules are code, not an AI model. It does not change a
registered Property or Client, and it does not create Jobs.

## Offer → interest → Assignment

**CURRENT:** a manager creates a Job, selects multiple cleaners, and creates
one Offer per cleaner. A cleaner can respond `INTERESTED` or `DECLINED`; the
manager retains assignment control.

**CURRENT transition:** an Assignment-aware Job may retain one or more explicit
manager-created Cleaner Assignments from interested Offers.

**CURRENT (Manager Fast Path V2; deployed 2026-09-29):** a
manager may also select an active Cleaner directly for a non-archived schema-v2
Job before work starts. This creates an Assignment without an Offer or
`INTERESTED` response, leaves other Offers unchanged, and does not record
Cleaner attendance acknowledgment. The existing Offer route stays available.

```text
Manager creates Job
→ Manager sends one or more Offers
→ Cleaner expresses interest or declines
→ Manager reviews private responses
→ Manager creates one or more Assignments
```

Interest never automatically assigns a Job. Cleaners must not see competing
Offers, responses, assignment count, or another cleaner's compensation.

**Cleaner picker context.** When the manager chooses cleaners, the picker
can show existing assignments on the service date, with recorded start
times, and sort candidates with recent completed work at the property first.
It uses at most 60 committed Jobs for the day and the last 40 completed Jobs
with a recorded completion timestamp for that property. One extra record per
query detects a truncated result. Counts describe the records consulted.
These hints preserve the existing selection and assignment rules. Only active
managers can read the underlying organization-scoped Jobs.

**Taking a cleaner off to offer the service to another.** "Remove" asks first, then
leads to the next step in the same place. The service leaves her app, she gets a
notice, and her manual invitation closes with it ("Reopen" undoes that). The manager
then offers the service to other cleaners. A first-to-confirm service starts a new
round: only the cleaners picked now can accept, and whoever left or declined is listed
last. "Replace" shows only when somebody else said she is interested.

**First-to-confirm offers:** a cleaner can explicitly confirm a live automatic
invite in the Cleaner Hub or through her own offer link. The same explicit
confirmation fills a spot for assignment-aware manual team invitations. The
server checks the current schedule and reserves each spot in a transaction.
Once the roster fills the Job, remaining invitations report that the service is
taken. An interest response alone never reserves a spot. The manager can still
assign directly before work starts.

A public link identifies its invitation. It does not unlock property access
or prove who holds the link. Access instructions still require the signed-in
Cleaner Hub and current assignment. A successful link confirmation records a
receipt in the manager's inbox.

**CURRENT v0 assignment acknowledgment:** after an interested cleaner's Offer
produces a current active Assignment, that cleaner can use the same still-valid
public Offer link to confirm they will be there. The server revalidates the
token, Offer, Job, and exact Assignment, then records a server timestamp and
source Offer ID on that Assignment. Repeated requests are idempotent. The
manager sees awaiting/confirmed for the active roster; the UI makes clear that
link possession does not verify the person's identity. This does not change
Offer response, Job or Assignment execution state, payment, or the manager's
start/completion controls. Removed/replaced, archived, expired, or otherwise
ineligible links cannot acknowledge. Legacy records without a safe Offer-to-
Assignment relationship are not retrofitted.

**REJECTED PILOT POLICY / PRODUCT HOLD:** the bounded
required-cleaner-count/capacity/start-gate implementation is preserved on
`hold/required-cleaner-count-2026-09-27`, not in deployable main or production.
Assignment roster behavior remains on the existing manager-authorized,
revision-protected path without this capacity gate. Gabi rejected its hard
full-team start block; a possible nonblocking count/warning remains a separate
design decision; see
[DEC-039](DECISIONS.md#dec-039--enforce-a-bounded-required-cleaner-count-per-job).

**CURRENT public Offer handoff:** before creating or replacing a pending
cleaner's public link, the manager confirms that cleaner's offered amount. The
amount is snapshotted on the Offer and is shown both on `/offer/:token` and in
the copyable manual WhatsApp message. If it remains blank, both show an explicit
“Amount not set / To be agreed” value. Only an older single-cleaner Offer with
no amount snapshot may fall back to its legacy Job payout; Assignment-aware Job
totals are not divided or treated as individual compensation. Interest/decline
and manager-controlled Assignment behavior are unchanged.

Where the manager has a Cleaner phone that can be safely interpreted as an
international number, **Open in WhatsApp** opens the same Offer message used by
Copy, prefilled for the manager to review and manually send. A missing or
ambiguous number leaves Copy available and explains that a valid international
WhatsApp number is needed. Opening WhatsApp is not evidence that a message was
sent; CleanFlow records no sent/delivered/read state.

**CURRENT (DEPLOYED 2026-09-28):** system-generated Offer messages use the
target Cleaner's `preferredLanguage`, independently of manager UI language.
The public Offer initially uses that same allowlisted language; its language
selector is an override kept on that phone. Missing or unsupported preferences fall
back to English. Cleaner contact projections include only name, phone, and
preferred language for manager handoffs; the public projection exposes only
the language code. Gabi/cleaner real-use validation is still pending.

## Normal and team Job execution

**CURRENT:** most Jobs use one Cleaner. Legacy Jobs use one assigned-Cleaner
field and move directly from `IN_PROGRESS` to `COMPLETED`; Assignment-aware
Jobs retain a manager roster for exceptional team work.

**VALIDATED REQUIREMENT / PLANNED:** a team Job can have several active
Assignments, each with its own timing/work state.

```text
Job ASSIGNED
→ one cleaner starts
→ Job IN_PROGRESS
→ each Cleaner can finish independently
→ Job-level evidence/checklist may arrive later from one Cleaner
→ Job COMPLETED
```

One Cleaner finishing does not finish every other Assignment. Exact aggregate
completion for a future execution model remains to be validated; manager QA is
not a mandatory normal completion gate.

**CURRENT (Manager Fast Path V2; deployed 2026-09-29):** a
manager can confirm completion of a non-archived `ASSIGNED` or `IN_PROGRESS`
Job when no initial Checklist Run exists. A server transaction checks both
records before recording `COMPLETED` and `completedAt`. If any initial Run
exists, the no-Run shortcut is closed. **Deployed pilot follow-up:**
an active manager may explicitly abandon an optional `DRAFT` Run and complete
an eligible Job in one transaction; saved draft/evidence/history remains and
the cleaner link is revoked. A `READY_FOR_REVIEW` Run still requires the
existing review/approval path; the manager cannot submit on the Cleaner’s
behalf. A completed Job cannot start a new Run. Neither completion path marks
payment or payout paid; see
[DEC-041](DECISIONS.md#dec-041--manager-fast-path-v2-keeps-assignment-checklist-and-completion-explicit).

## Job lifecycle

**CURRENT legacy lifecycle:**

```text
UNASSIGNED → OFFERED → ASSIGNED → IN_PROGRESS → COMPLETED
```

## Checklist context revision

**CURRENT Phase 5A foundation:** a Job has a monotonic
`checklistContextRevision` used only to invalidate a future cleaner checklist
capability when its access context changes. Missing legacy values are treated as
`0`; no read backfills them.

```text
Property / schedule / archive state / cleaner roster changes
→ Job revision advances atomically once
→ a future stale cleaner capability must be rejected
```

The initial eligible execution set is `ASSIGNED` and `IN_PROGRESS`; moving
within that set does not advance the revision. Pricing, payout, payment, notes,
provenance, and checklist answers are outside this revision boundary.

In [Service types V1](SERVICE_TYPES_V1.md), the selected Job type supplies
extra tasks for a new Run. Type edits do not advance the access revision.
When an assigned cleaner next opens an untouched draft in the Hub, its snapshot
can refresh to use the current service type, Property and checklist settings.
A Run with saved work keeps the definition under which the work started.

## Checklist photo evidence

**CURRENT Phase 5D.1 pilot flow:** a cleaner holding an active capability may
take or choose one JPEG, PNG, or WebP image (up to 5 MB) for the frozen
`living-belongings` requirement while the Run is `DRAFT`. The Function derives
the private Storage location, then rechecks capability, Job, Run, and context
before recording server-owned metadata. Retrying identical bytes is safe; the
browser never receives a Storage path or durable download URL.

```text
DRAFT + active capability
→ private evidence saved for living-belongings
→ reload shows safe evidence metadata/image through the same capability
→ READY_FOR_REVIEW requires that evidence and becomes read-only
```

This is evidence collection only, not Assignment completion, email delivery,
or a generic photo system. After `READY_FOR_REVIEW`, an active manager may
explicitly approve the reviewed Run to complete its eligible Job; that manager
action does not mark payment or payout as paid.

**Photo failure evidence V1 is deployed (2026-09-28):** the public checklist
records allowlisted browser and server upload stages, coarse file type/size,
outcome, and random correlation IDs. A success is recorded only after the
server confirms saved evidence. Diagnostics exclude bearer tokens, filenames,
photo bytes, storage paths, checklist answers, and Property/Client data; they
do not write operational records. Browser-side diagnostics may not arrive
while offline. This evidence has not yet identified the real mobile upload
failure, which remains unresolved.

## Client cleaning report

**CURRENT deployed pilot flow:** once the Checklist Run is
`READY_FOR_REVIEW`, an active manager can create a client report link, copy/open
the newly issued link, replace it, or revoke it. The single report capability
expires after seven days. The client opens a mobile-friendly, read-only page
without an account; the manager manually shares the link through their existing
communication channel.

The report is projected only from the Run's frozen Property/Job snapshots,
`resolvedDefinition`, the exact saved draft revision locked by
`READY_FOR_REVIEW`, and its saved required photo. It includes checklist labels
and answers, inventory answers, cleaner-entered issue/general notes, Property
name, service date, and saved evidence. It excludes access instructions/codes,
manager notes, client/cleaner private data, prices, payout, IDs, and capability
metadata. Public reads do not mutate the Job, Run, draft, evidence, or
capability. The report does not complete the Job or change payment state.

**Issue #81 local candidate (not deployed):** multi-photo policy Runs append
one required belongings image and optional extras. Only server-confirmed
evidence satisfies readiness. The cleaner may retry or remove evidence only
in DRAFT; READY remains immutable. Manager review and the frozen client report
show all saved authorized photos lazily. Historical single-photo Runs/reports,
manager approval and payment behavior remain unchanged. Physical iPhone
acceptance is a separate gate; see `MULTI_PHOTO_CHECKLIST_V1_CANDIDATE.md`.

```text
Cleaner saves checklist, inventory, notes, and required photo
→ cleaner marks Run READY_FOR_REVIEW
→ manager reviews saved Run content
→ manager creates/copies a seven-day client report link
→ client opens a read-only report without an account
```

Automatic email/WhatsApp delivery, a client account/portal, and PDF generation
remain out of scope. Manager approval and Job completion are separate explicit
manager actions; creating or opening a report does not trigger either action.

**PLANNED:** future aggregate execution derivation must retain the distinction
between Job and Assignment state. Any `WAITING_FOR_QA` state is optional and
requires a focused validated workflow.

`CONFIRMED`, `CANCELLED`, and `REOPENED` are not part of the currently planned
core lifecycle. They require separate discovery before addition.

## Assignment execution

**VALIDATED REQUIREMENT / PLANNED:** a Cleaner Assignment will own its own
start, finish, and work duration. Future submission/approval states need a
separate financial/execution design.

**OPEN QUESTION:** the exact treatment of a removed, replaced, or late-added
Cleaner Assignment requires a dedicated manager override workflow.

## Pricing and hours

### Fixed-price example

A Job may charge the Client a fixed amount. Each Cleaner Assignment may also
have its own fixed compensation. A two-cleaner Job can therefore have one Client
charge and two independently payable Cleaner amounts.

### Hourly example

A Job may charge the Client an hourly rate using manager-approved
client-billable hours. Each Cleaner Assignment may have an hourly rate using
that Cleaner's manager-approved payable hours.

```text
Cleaner reports worked hours
→ manager reviews/approves hours
→ compensation is calculated
→ manager may apply an explicit override with a reason
→ approved payable amount becomes stable
```

Elapsed time does not automatically define pay. Client-billable hours and
Cleaner-payable hours are independent business concepts.

The manager does not depend on that report. From the service day on she can type
the hours herself, and sees the pay before saving. Once the day has passed, "Add
hours" is the suggested next step. Saving the last hours also completes a service
that has no checklist, because only completed services count in the weekly close
and the invoice. A service with a checklist still ends through the checklist.

## Payout workflow

**CURRENT:** a manager can record a payout for an eligible completed legacy
single-cleaner Job. Payment proof is optional manager-only evidence.

**PLANNED:** payouts become Assignment-aware:

```text
Completed and approved Assignment
→ unpaid Cleaner worklist
→ manager reviews selected Assignment items
→ payout record is created
→ selected Assignments are marked paid atomically
```

One Cleaner Assignment must never be included in two payouts. Payout state is
independent from whether the Client has paid an invoice.

## Client invoicing and payment

**PLANNED:**

```text
Eligible completed Jobs
→ invoice preparation
→ manager review
→ invoice sent
→ awaiting payment
→ payment received / reconciled
```

An Invoice may include multiple Jobs. Invoice delivery state and client payment
state are separate. A cleaner payout may occur before corresponding Client money
is received.

PDF generation, email/WhatsApp delivery, bank-transfer reconciliation, and
payment processing are not currently implemented.

## Recording unavailable days

An active cleaner can add or remove a period from Account in My Schedule.
The form accepts inclusive dates and an optional time range on one day. The server
refuses a period on a day when she already has a service, even for part of that
day, and the form asks her to talk to the manager. Recording a block leaves
the Job, its roster, its offers and its notifications unchanged.

An active manager can also add or remove periods from the cleaner's profile.
This includes inactive profiles and never grants Hub access. On a day with a service
the period is saved, and the notice opens each service so that it can be offered to
another cleaner. When the manager
opens a picker, the app reads current and future periods for that Job date
once. A known start time is compared with each partial-day period. With no
start time, the picker shows the possible conflict and its hours. The bulk offer picker initially hides confirmed conflicts. The manager can
reveal the unavailable cleaners and explicitly select one with a warning.
Possible conflicts stay visible, as does property experience. Individual
assignment and replacement remain available to the manager.

## Rescheduling workflow

**CURRENT deployed pilot flow:**

```text
Manager changes Job schedule
→ prior schedule is recorded
→ Job schedule revision and checklist context revision advance atomically
→ existing Offers and Assignments remain historically intact
→ Job worklists and reminder calculations use the current Job schedule
→ manager is warned that manually sent external messages may be stale
```

The system must not silently delete an Offer, Assignment, or history because a
date changes. Only non-archived `UNASSIGNED`, `OFFERED`, and `ASSIGNED` Jobs
can be rescheduled. In-progress/completed/archived Jobs are locked. If
checklist work has started (a saved answer, a photo or a submitted Run),
rescheduling is locked. A blank `DRAFT` Run, such as one created to prepare a
reminder, does not lock the date: its copied date and time change in the same
transaction, and any link already issued becomes stale and must be sent again. Browser clients
cannot update schedule fields directly; a manager-authorized callable writes
the Job and its `scheduleHistory` record in one transaction.

**Issue #58 candidate:** a confirmed date change requests one response from each
current Assignment. The signed-in cleaner sees her own previous and new schedule
in the Inbox, agenda and service details, and can confirm or decline there.
If the earlier schedule is unavailable, only the current one appears. The Hub
asks for confirmation before a decline. Push uses a fixed localized notice.
Opening the updated Hub upgrades the local lock-screen display of an existing
installation. Older workers can still show the previously supported date and time. A
decline removes only her Assignment, keeps its audit and alerts the manager
to the vacancy. Pending invitations use the current schedule. A closed
automatic batch remains closed when a separate manual replacement is offered.
The manager can prepare a WhatsApp draft linking to Minha agenda.

## Property defaults and Job snapshots

When a manager selects a Property, CleanFlow can populate reusable instructions,
access information, parking, supply requirements, checklist references, photos,
and default pricing.

Job-specific changes do not silently overwrite the Property. Later Property
edits do not rewrite what applied to historical work.

## Cleaner-facing workflow and privacy

Cleaner experience remains mobile-first, browser/PWA-friendly, and low friction.
Potential actions include responding to an Offer, viewing assigned work,
starting work, submitting evidence/hours, reporting an Issue, and submitting
completion.

Public or cleaner-facing views show only action-relevant information. They must
not expose client charges, profit, other cleaner compensation, internal notes,
unrelated Offers/Assignments, or private financial state.

## Issue workflow

Issues are separate from Job lifecycle:

```text
Cleaner reports Issue
→ Issue becomes OPEN
→ manager reviews/intervenes
→ manager resolves Issue explicitly
```

A Job can remain `IN_PROGRESS` while an Issue is open. A rare callback after
completion should be an explicit Issue/callback concept, not a normal lifecycle
rollback.
Confirmed categories include access, supplies, broken item, heavy cleaning, and
other. Categories aid filtering but must not block descriptive reporting.

## Reminders

**CURRENT DESIGN-PARTNER PILOT:** a manager may copy a cleaner-safe message and paste it
manually into WhatsApp. Manager push summaries run at 19:00 America/Los_Angeles
for tomorrow's Jobs; 07:00 America/Los_Angeles is a morning summary of today's
Jobs plus a preview of tomorrow's and what needs doing. They contain counts
only, use the current Job schedule, and skip archived/non-operational Jobs. The
19:00 push is not sent when tomorrow has no operational Jobs; the 07:00 push is
not sent only when both today and tomorrow are empty.

The assigned-cleaner reminder preview may also open its exact visible message in
WhatsApp when the assigned Cleaner's number is safe to target. Sensitive
parking/access/key details remain excluded unless the manager explicitly opts
in within that preview. The Copy fallback remains available; opening WhatsApp
does not record a send or delivery.

**CURRENT (Manager Fast Path V2; deployed 2026-09-29):** the
manager may opt to include a checklist link in that same reminder. Preparing
the link creates a Draft Run if absent and issues a capability for the selected
assigned Cleaner. Copy/Open in WhatsApp is available only while the prepared
link is current for that Cleaner. Replacing an active capability requires an
explicit warning and invalidates its previous link. Because each Run has only
one active capability, this bundled handoff cannot give multiple team members
simultaneously usable checklist links. It remains a manual send with no
sent/delivered state.

The first manager link uses the snapshot frozen when the Draft Run was created.
When the manager reissues a link from Job Detail or the reminder, the same
transaction can refresh the snapshot from the current Property and checklist
template if there is no persisted draft or photo activity. A persisted draft
keeps the snapshot even if its answers were cleared. The link rotates on the
same Run, and the manager sees whether the snapshot was updated or kept because
work had started. If the Property is missing or a new checklist cannot be
started, an eligible link can still be issued with the existing snapshot.

**CURRENT (DEPLOYED 2026-09-28):** the reminder's system-generated text and
date formatting use the assigned Cleaner's allowlisted `preferredLanguage`,
not the manager UI language. A manager-facing label identifies the message
language. Property instructions and explicitly opted-in access text remain
verbatim, so a message may contain more than one language. The public Checklist
uses the capability-scoped Cleaner's preferred language as its initial locale;
the selector is page-local and does not update the Cleaner record. Real
Gabi/cleaner validation remains pending.

**VALIDATED REQUIREMENT / PLANNED:** later reminders may include:

- new Assignment notification;
- upcoming service reminder;
- expected-start reminder;
- late/not-started escalation;
- weekly payroll reminder.

Cleaner reminder delivery channel, timing, timezone behavior, retry policy, and
user controls remain **OPEN QUESTIONS**. Manager planning/execution summaries
use a durable at-most-once delivery claim; reminders must use the current
schedule revision and must not duplicate payment or operational actions.

## Historical operations workflow

Managers need one cross-client operational history with date range, Client,
Cleaner, Property, status, and financial-state filters. The dashboard should
remain bounded and action-oriented; the Jobs worklist holds deeper history.

The Jobs worklist opens on open work and lists all of it, overdue included;
deleted records never count toward what is shown. Choosing one day, a period
or "With photos" includes completed services; "Completed" and "All" remain
one tap away.

Deleting a Job archives it and requires a reason: the client cancelled, it was
created by mistake or duplicated, or other (with a short text). The Job keeps
`archiveReason` and `archiveNote` (up to 200 characters) after a restore. The
confirmation says when an assigned cleaner will be notified. Clients,
Properties and Cleaners keep the plain confirmation. The reason is required by
the manager app, not by the security rules.

When a manager creates, offers or directly assigns a Job, the app says when
the same Property already has open work on that day. Two services can be
legitimate, so the notice never blocks. Offer and assignment link to the other
Job; the creation form does not, so unsaved entries are kept. A Cleaner's
"Already scheduled that day" label also names the house.

Financial filters must distinguish at least:

- unpaid to Cleaner;
- unpaid by Client.

They must not be represented by one generic payment status.

## Future reservation synchronization

Guesty, Hospitable, and related synchronization remain future work after the
internal Job/Assignment model is stable.

```text
New external reservation
→ create or associate Reservation
→ create or reconcile related Job

External schedule change
→ update Reservation fact
→ explicitly reconcile Job schedule

External cancellation
→ update Reservation fact
→ explicitly review related Job, Offers, and Assignments
```

Synchronization must be idempotent, preserve external references, and audit
meaningful changes.


## Notification Inbox (Issue #85 candidate)

Manager and Cleaner Hub users can open a server-backed Inbox, filter by read
state and open currently authorized targets. An event remains in history when
push fails. The manager can issue a one-time additional-device code to preserve
a cleaner's existing sessions. Replacement and revocation retain their
access-reset meaning. See the [notification runbook](NOTIFICATIONS_V1_85.md).

### Reporting and approving hourly work

In the Cleaner Hub, an assigned cleaner can submit her elapsed time while the
Job is in progress, after its checklist is submitted, or after completion.
She confirms before sending. The Hub then displays the submitted time and
approval status. An identical retry returns the original result. Time rounds
to the nearest five minutes, so two minutes round to zero and three to five.
Touch-ups default to 120 minutes. A longer duration requires a deliberate
manager entry.

Managers review each person's minutes in Job Detail and can correct or remove
an approval until that cleaner is paid. An hourly client pays for the sum of
the roster's approved minutes. Each hourly cleaner's own approved minutes
determine her pay. Weekly close lists Jobs that still need approval.
A completed Job can record payment for an approved individual share while
someone else's hours are pending.

The manager can edit prices after approval. Updating Job-based cleaner rates
recalculates approved, unpaid shares and records the changes together. Saved
cleaner agreements keep their terms. After a payout is recorded, the manager
uses **Correct client price** and provides a reason to update the client
charge. Weekly close uses verified receipts for the amounts already paid.
The app records payments made outside CleanFlow.

**Remove approval** retains the cleaner's submitted time and clears the
approval and derived client hours. It remains available for unpaid work and
for the separate roster changes that require approval removal.

## The day before

1. **08:00.** Each cleaner with a job tomorrow gets one reminder. The manager
   gets one notice that says how many were reached and who was not, to message
   on WhatsApp.
2. **During the day.** In My Schedule the cleaner answers "I confirm" on each
   job of today and tomorrow. A new time is answered first. Who cannot go tells
   the manager: there is no decline here.
3. **19:00.** The manager's reminder says how many jobs of tomorrow are still
   without a confirmation, once every job has a cleaner.
