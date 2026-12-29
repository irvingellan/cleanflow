# CleanFlow — Current State

## 2026-12-26 — Services that repeat · review candidate

A manager can create a client's weekly, fortnightly or monthly services at once, put the same
cleaner on them, add dates near the end, and stop. Behavior:
[Services that repeat](WORKFLOWS.md#services-that-repeat). Code: `src/features/repeating-services/`
and `functions/src/managerDirectAssignmentService.js`. A new Function, `assignCleanerToRepeat`,
must be deployed before Hosting; `syncCleanerAgendaOnJobWrite` and `listNotificationInbox` change so
that several services arrive in one notice. No Rule or index changed, and the new fields (`repeat`
on a Job, `noticeGroup` and `serviceCount` on a notice) are optional. Verified with unit tests, the
emulators and the synthetic harness in Chromium and Playwright WebKit. Not verified on a physical
device or with real push delivery.

## 2026-12-26 — Paste a list of properties · review candidate

A manager can paste a list and register its Properties and new Clients together, after
reviewing them. Behavior: [Pasting a list of properties](WORKFLOWS.md#pasting-a-list-of-properties).
Code: `src/features/property-paste/`; the card with the pasted text is shared with
`src/features/schedule-paste/`. Frontend only: no Function, Rule, index or stored field changed,
and the records are saved by the existing `createClient` and `createProperty`. Verified with unit
tests and the synthetic harness (`e2e/pilot-feedback/paste-properties.spec.js`) in Chromium and
Playwright WebKit. Not verified on a physical device or with a company's real list.

## 2026-12-26 — Cleaner app: first services and pay with cents · review candidate

A cleaner who opened the app before she had any service stayed on an empty "Today" after her
first ones arrived. The agenda now chooses its list when they arrive. Her pay is written with
the cents ("$80.00"), as in the rest of the product. Frontend only.

## 2026-12-26 — Offering a service: one tap less · review candidate

The suggested next step of a service nobody was offered yet opens the list of cleaners. It used to
scroll to the Offers section, where the same button had to be tapped again. When the history of a
house is longer than the 40 cleanings the list reads, the list says so instead of warning that a
search limit was reached. Frontend only.

## 2026-12-23 — Paste schedule · review candidate

A manager can paste a message, a copied table or notes and create the services found in it,
after reviewing them. Behavior: [Pasting a schedule](WORKFLOWS.md#pasting-a-schedule). Code:
`src/features/schedule-paste/`. Frontend only: no Function, Rule, index or stored field changed,
and the services are saved by the existing `createJob`. Verified with unit tests, the synthetic
harness (`e2e/pilot-feedback/paste-schedule.spec.js`) and the full application on local emulators,
in Chromium and Playwright WebKit. Not verified on a physical device.

## 2026-11-22 — External performance audit follow-up · review candidates, not published

An external audit listed five performance items. Each was checked against `main` at `1ca8dac`;
the results are in [the audit follow-up](performance/audit-2026-11/README.md). Two fixes are open
as separate pull requests: late issue and assignment responses in Job Detail, and agreement reads
for team Jobs that are already paid. Dashboard reads, thumbnail memory and frontend payload were
measured and left unchanged; each needs a decision listed in that document. All numbers come from
synthetic data in a development workspace. Nothing was deployed and nothing was verified on a
physical device.

## 2026-11-15 — Service types V1 · review candidate

The manager can choose Standard, Deep cleaning, Move-out / move-in, or
Post-construction. The current type appears in the manager's Jobs and the
cleaner's assigned Agenda. Old Jobs default to Standard. New Runs freeze
the selected type and append its tasks to the Property checklist. The client
report and its portal entry read the frozen type. Legacy Runs retain their
stored task, evidence and inventory definitions.

The review stack starts at `2d4b565` with [model and Rules #123](https://github.com/irvingellan/cleanflow/pull/123),
then [forms and screens #124](https://github.com/irvingellan/cleanflow/pull/124)
and [checklist and Functions #125](https://github.com/irvingellan/cleanflow/pull/125).
The [design and release plan](SERVICE_TYPES_V1.md)
lists the existing Functions in scope. Validation uses synthetic emulator
records. Production rollout and physical acceptance are pending.

<!-- cleanflow-engineering:begin -->
## Unified Engineering checkpoint · 2026-11-11

- Issue #83 tracks consolidation. The local engineering candidate starts
  from the Production source `0f9735f5641815f00f6ef0912621dee6cb62b9a8`.
- Read-only Production verification matched Hosting `b66d088c9aaaa728`,
  26 assets, 54 Function configurations and the sealed Rules and schedules.
  The prior layout release points to the finalized `00bd608` rollback.
- Irving confirmed that the public GitHub repository `irvingellan/cleanflow`
  is the official source. GitHub `main` was verified at the Production
  baseline `0f9735f` before integrating the engineering and startup PRs.
- GitHub integration and Production deployment are separate. Production
  publication requires Irving's explicit GO.
- Local workflow and verification details are in
  [Unified Engineering](engineering/UNIFIED_ENGINEERING.md). Dated
  deployment notes below describe their original checkpoints.
<!-- cleanflow-engineering:end -->

## Refactor Phase 2 — one bundle per entry (2026-11-16, not published)

- `App.jsx` loads one lazy entry per URL (manager, cleaner agenda, public offer, public checklist, client report, client portal, checklist preview), so a cleaner or a client no longer downloads the manager application. Sizes are in [the refactor baseline](performance/REFACTOR_BASELINE.md).
- The HTML startup fallback stays visible until the entry has rendered. A failed entry chunk shows the same recovery message and retry button as a failed startup; nothing inside the manager application is lazy.
- Module preload is off in the build, because WebKit never retried a module whose preload had failed. Verified in Chromium and Playwright WebKit, not on a physical iPhone.

## P0 startup reliability — GitHub candidate (2026-11-11)

This candidate started at verified live source `0f9735f` and is based on
the public GitHub integration line. Entry, Auth, manager verification,
Dashboard and Cleaner Hub have bounded startup recovery and local stage
diagnostics. The manager Dashboard
uses Firestore Lite for one-time server reads after manager verification.
Local public probes and Hosting asset retention cover the bundled entry.
The affected physical devices and field trigger still require confirmation.
No rollout, infrastructure, Rules, Functions or data changes.
See [startup reliability](P0_STARTUP_RELIABILITY.md).

## 2026-11-05 — Cleaner push test notices (Issue #85)

`claude/cleaner-push-test-button` adds one callable, `cleanerPushTest`:

- A manager, from the cleaner's **Acesso à Minha agenda** panel with phone
  alerts on, sees how many of her phones are active and can send a test notice
  to all of them.
- A cleaner with an active registration can send a test to her own phone only
  (**Testar neste aparelho**); the record carries `targetSessionId`.

A test is a `PUSH_TEST` Inbox record delivered by the regular sender, so it
exercises the real path. Limits per cleaner: one per minute and ten per UTC day,
stored server-only in `organizations/{org}/cleanerPushTests/{cleanerId}` with the
requester's role and uid. The callable waits up to 12 s for the provider result;
provider acceptance is not proof of display. The update tool can now remove the
test Function when rolling back to a release that predates it.

## 2026-11-05 — Cleaner push: manager switch and rebind fix (Issue #85)

Production runs the cleaner push pilot on the Definitive UI. Each cleaner
profile has a manager switch, **Avisos no celular** (`pushAlertsEnabled`,
`pushAlertsEnabledAt`), that replaces the per-device terminal grants. Only
events created after the switch was turned on are pushed. Production still
refuses the `enabled` mode, so the switch is the per-cleaner gate.

Fix on `claude/cleaner-push-rebind`: an installation that lost eligibility
(switch off, expired grant) invalidates its local binding but keeps its
revision. A later enrollment repeated the same server revision, the client
correctly refused to restore it, and the device showed "superseded" while the
worker dropped every notification. Enrollment now sends `rebind: true` in that
case and the server issues a new revision and binding. The in-place update tool
(`scripts/releaseNotificationBUpdate.mjs`) can now chain from an earlier sealed
update, and its rollback restores that update.

## 2026-11-04 — Definitive UI V1 (Claude, local, not published)

`feature/definitive-ui-v1` replaces the legacy manager header/centred column with
one design system across manager, Inbox, Cleaner Hub and checklist: forest sidebar /
rail / phone tabs, decision-first Home, Services list beside the open Job (≥1280),
Job detail with a next-step rail, Inbox cards, shared icons and light/dark roles.
Frontend only, built on Production `12f432d`; no Functions, Rules, data or
transport change. Visual direction chosen by Claude; not yet reviewed by the
operations manager. See [DESIGN.md](../DESIGN.md) and
[the Codex mission](definitive-ui/CODEX_NEXT_ACTION.md).


## 2026-11-04 — Release B pilot infrastructure configured (Issue #85)

The dedicated `CleanFlow Cleaner Hub Messaging` Web App now exists in the
existing Production Firebase project. Its public binding matches the manager's
project and sender. The Console public VAPID fingerprint matches the already
published manager key. A readback matched the COMPLETE Release A Hosting,
Rules and Function revisions after app registration. The manager transport
and cleaner Inbox continue on Release A.

The Release B branch prepares a pilot whose registration and sender require
an expiring exact account, session, device, organization and release approval.
The Production pilot, real sends and physical acceptance await separate
authorization. The Sandbox Functions inventory limitation is independent.
See the [pilot procedure](NOTIFICATIONS_RELEASE_A_RUNBOOK.md#release-b-pilot).

## 2026-11-04 — Release B qualification prepared locally (Issue #85)

A fresh read-only comparison matches the complete Release A receipt, including
43 Function revisions, Rules, all 15 Hosting assets and manager FCM settings.
The dedicated Production cleaner Web app is missing. Release B now has
separate Sandbox pilot configuration, evidence gates, a sealed targeted
executor and an Inbox-preserving rollback. The live A source and artifacts
remain preserved. Device acceptance, Console VAPID confirmation and app
configuration require separate authorization. See the
[Release B runbook](NOTIFICATIONS_RELEASE_A_RUNBOOK.md#release-b-preparation-and-qualification).

## 2026-11-04 — Integrated Release A published and verified (Issue #85)

Production serves `12f432dd46a6c93e45bfb78ac1993568143c3840`
from `codex/release-a-claude-ux-85`. Hosting version `2aa48a01a2244d34`
(release `1793827781258000`) matches all 15 reviewed assets. Firestore
Ruleset `c245509c-bf5f-465a-852a-1f184f35feb9` matches the approved source.
The sealed release applied 4 Function creations and 18 updates in order.
The 21 outside-scope revisions stayed at their baseline, and all 43 Functions
are ACTIVE on Node 22. The release receipt is COMPLETE and the mutex is available.

The release enables the durable Inbox alongside the manual Offer workflow and
the integrated cleaner agenda. Cleaner push and automatic Offer creation
remain disabled. The manager notification routes and FCM reminder settings
match the reviewed plan. The prior Hosting release and hash-verified assets
are preserved. The compatible Inbox-off rollback remains available.

Both fresh preflights passed 21/21 and reproduced the authorized seal. The
security and deployment guard rerun passed 154 checks. Production verification
matched the SHA, asset hashes, Rules, Function revisions and Hosting routes.
Chromium and WebKit reached the access gate for the agenda and Inbox deep link.
The Inbox read endpoint returned 401 without a session. The authenticated Inbox,
cleaner session, agenda navigation and manual Offer decision flows were covered
by the sealed emulator tests. Acceptance with existing Production accounts
and physical devices remains pending. Release B stays gated separately.


## 2026-11-04 — Release A + Claude UX (isolated local candidate)

`codex/release-a-claude-ux-85` selectively integrates the visual source
`0b1f686` onto sealed Release A `1faf4ba`. The original worktree/seal remains
preserved. Interested-cleaner decisions, complete future-agenda navigation,
Inbox focus and checklist copy are integrated; private access, real pending
checklist projection and server photo-requirement contracts remain deferred.
Backend, Rules and the 4-create/18-update scope are unchanged. See the
[integration comparison and gates](RELEASE_A_CLAUDE_UX_INTEGRATION.md).


## 2026-11-04 — Notifications Release A review (local candidate)

Release A is narrowed to four creates and 18 updates, Firestore Rules and
Hosting. Automatic Offer activation and cleaner push are staged separately.
The local release plan uses exact SHA and manifests, a compatible Inbox-off
rollback, and a Production drift and mutex guard. See the
[review matrix](NOTIFICATIONS_RELEASE_A_MATRIX.md) and [runbook](NOTIFICATIONS_RELEASE_A_RUNBOOK.md).

## 2026-11-04 — Notifications V1 Phase 2 (local candidate)

The Issue #85 worktree adds paged Inbox reads, reduced automatic-offer agenda
fanout, worker and installation race tests, diagnostic detail and a staged
read-only release preflight. Production still runs the published Hub pilot.
See [Phase 2](NOTIFICATIONS_V1_85_PHASE2.md).

## 2026-11-04 — Notifications V1 (Issue #85, local candidate)

`codex/notification-reliability-v1-85` adds an authorized Inbox for managers
and cleaners, per-installation cleaner push registration, and bounded
technical diagnostics. The manager reliability patch and the local #86
award flow are integrated on the published Hub source. The cleaner push
transport requires separate release configuration and physical validation.
See [Notifications V1](NOTIFICATIONS_V1_85.md).

## 2026-11-04 — First Accept Wins V1 (Issue #86, local candidate)

`codex/first-accept-wins-86` derives from the published Cleaner Hub source and
its documentation checkpoint. A manager can opt an eligible single-slot Job
into a new automatic batch. The authenticated server transaction awards one
Assignment, records the method and timestamp, and closes the batch. The prior
manual Offer flow remains the default. The cleaner-safe projection shows the
winner's Job and the other invitees' unavailable state.

See [First Accept Wins V1](FIRST_ACCEPT_WINS_V1.md) for the contract, test
commands, release and rollback gates, physical-device protocol and visual
handoff. This candidate is local. The deployed Hub pilot is recorded below.

## 2026-11-03 — Cleaner Hub V1 Production pilot (Issues #84 / #85)

**Published for controlled pilot; physical iPhone and Android acceptance pending.**
[Minha agenda](https://clean-flow-prototipo.web.app/agenda) serves verified build
`a593daf636024d6830bf89c75bd7f6353b4b759f` from `codex/cleaner-hub-pilot-release`, Hosting version
`53fd5625bddc1d95` (2026-11-04T04:34:01.785Z). The 14 application files match prepared manifest SHA-256
`ddbc29c2e86ff71e5539acb6551c4679724d323efbad502b457cfdb558c173e5`.

The release is a selective Hub port onto actual Production source
`b7b0eeac5374a8ffb072972c671f8803b680a1a0`. The original visual and functional
branches, remote main, prior backups and STOP history are preserved.
Unreleased Notification Reliability remains out of this release. Exactly eight
Hub Functions were added; all 31 previous Function revisions are unchanged.
All 39 are ACTIVE Node 22 in `us-central1`, configured max 20. The three new
Firestore triggers are ready in `nam5`. Hub Rules ruleset: `03de7532-ddb1-4f6e-b6d7-137d0717572d`.

The one signing binding grants `roles/iam.serviceAccountTokenCreator` to
`serviceAccount:470414797064-compute@developer.gserviceaccount.com` on
`projects/clean-flow-prototipo/serviceAccounts/470414797064-compute@developer.gserviceaccount.com`
only. Previous policy: no bindings, etag `ACAB`. Project IAM is unchanged.
No SMS, billing, secrets, Storage Rules, indexes or customer-data test writes.

Validation: 124 unit files / 1,384 tests; 10 Hub security; 82 manager security;
1 Hub E2E each on WebKit and Chromium; 42 guards with the three runtime guards
rerun after final trigger configuration; Production build and diff check.
Public smoke verified the landing, hashes, manifest, and empty/unauthorized
callable responses. No real activation code, session, or checklist was used.

The operations manager picks one cleaner and one legitimate Job, privately gives
the single-use code for immediate redemption, and observes the assigned work.
On iPhone, install from Safari first, then redeem inside the Home Screen icon.
Verify closing/reopening retains the session and an eligible checklist opens.
The code establishes possession, not independent identity. A server-confirmed
projection can still lag a source change. End access before offboarding to
revoke Hub-issued checklist links; a manager-issued link remains independent.
See [Cleaner Hub V1](CLEANER_HUB_V1.md) for recovery and rollback.

## Issues #81/#82 — integrated Multi-Photo + Node22 candidate (2026-10-21)

Local-only `codex/multi-photo-node22-release-candidate` selectively composes
Multi-Photo `ba3fa84` with PolicyB `1d8a6b6`; original trees/WIP/refs preserved.
Only engine22/global preserveExternalChanges/max20 change runtime source; gallery,
optimizer, evidence contracts, permissions and visual styling are not rebuilt.
Fresh runtime3, focused225, actual WebKit2 and build/Hosting guards22 pass;
same-day full1351/security82/optimizer28/gallery4 evidence is byte-bound/reused.
Read-only Production:31ACTIVE,26Node22/5Node20; exact8update plan, no create/delete/
recreate/IAM mutation. Hosting still5c2e524; both STOP files remain authoritative.
No deploy/merge/push/billing/customer-data change. Stage compatible4Functions,
then exactSHA Hosting, then createChecklistRun LAST for new20photo/50MiB Runs;
runtime-only publicOffer/reminder upgrades are separately named in the plan.
Legacy Runs stay single-photo; never blind-roll back after policy2 state exists.
Physical camera/detail/retry/submission/PWA/report gates remain distinct from
the prior private iPhone10photo/reload PASS. See
`MULTI_PHOTO_NODE22_RELEASE_CANDIDATE.md`; exact finalSHA/manifest in local handoff.

## Issue #81 — functional-only revalidation (2026-10-21)

Resumed existing `codex/checklist-multi-photo-v1` at `588a1fd`, without rebuild
or visual polish. No application/backend behavior changes were needed. Added
regressions for partial batch failure/retry, selection21 admission and persisted
ordered20-photo reload/display/report. Fresh Node22 local evidence:282 focused,
119 files /1,351 unit,82 security,28 optimizer +4 gallery +4 actual emulator
Chromium/WebKit integrations and22 build/environment/Hosting guards passed.
Historical single-photo compatibility is preserved. READY FOR CONTROLLED PREVIEW
/ RELEASE REVIEW, not Production GO: preserve the separate Node22 STOP and
reconcile runtime/capacity/source before release; complete physical-device gates
beyond the earlier10-photo/reload PASS. No push/merge/deploy/billing/Production
data access or visual changes. See `MULTI_PHOTO_FUNCTIONAL_READINESS_2026-10-21.md`.

## Issue #81 — Production-compatible release-review candidate (2026-10-14)

Existing isolated `codex/checklist-multi-photo-v1` implementation is preserved;
this checkpoint adds verification/release documentation, not new behavior.
Issue #81 records owner-reported physical iPhone Safari PASS for ten uploads
and persistence after reload. Camera, detailed quality/memory, installed PWA
and real Cloud Storage end-to-end acceptance are not inferred from that report.

Actual Node 20.20.2 verification passed: Functions ESM loading, 119 files /
1,349 unit tests, 82 actual isolated security tests and four real
Auth/Firestore/Functions/Storage/Hosting Chromium/WebKit integrations. The
Functions emulator explicitly used host node@20. Another 28 native optimizer
and four gallery browser regressions passed. Historical V1 reports, all-photo
manager/report views, quotas/concurrency/retry/removal and privacy remain covered.

Remote main remains `8bc7016`; Production Hosting remains `5c2e524`.
Their application source is identical (only CURRENT_STATE differs). Approved
completion/Safari/private-origin ancestors remain intact. Separate V2 RC
`7f941b7` remains unchanged. Billing was already enabled; GET-only metadata
verified the firebasestorage.app bucket in US-WEST1 and no public IAM/default
object-ACL principal. No objects/customer data were read; no billing was changed.

Temporary multi-photo private Serve handler/gateway/emulators were stopped
with ownership checks. Disposable test runtimes exited; Tailscale itself and
unrelated/original runtime were preserved. No merge, push, cloud deploy or
Production data mutation. See `MULTI_PHOTO_V1_RELEASE_REVIEW.md` for consumption,
release/rollback gates and evidence limits. Node20 decommission is scheduled for
2026-10-30; compatibility does not remove that separate release-calendar gate.

## Issue #81 — Multi-photo checklist V1, local candidate (2026-10-13)

Isolated branch `codex/checklist-multi-photo-v1`, based on `82ead8c`, preserves
the approved completion UX and private-origin guard. Application checkpoint
`cc1bf99`; actual-backend test checkpoint `e231120`. Newly created Runs freeze
evidence policy version 2: initially 20 photos / 50 MiB, one server-saved
belongings photo required, extras optional. Historical policy-absent Runs and
single-photo reports remain unchanged; no migration.

Native sequential optimization admits at most 20 MiB / 16 MP per source and
targets a 1920px longest edge / JPEG .85, without upscaling or output growth.
HEIC/HEIF remains unsupported. Fresh-Blob Safari transport and readiness-first
submission remain intact. Per-photo retry, DRAFT removal, private authorized
manager/report images and server count/byte/content reservations are included.
Unknown Storage writers remain charged conservatively; there is no periodic
orphan worker or hard native-memory/cancellation guarantee.

Local synthetic validation: 119 files / 1,349 unit tests, 82 security tests,
28 native optimizer browser cases, four gallery browser cases and four actual
Auth/Firestore/Functions/Storage/Hosting integration cases. Manager integration
uses real authorized callable projections, not the complete authenticated shell.
Physical iPhone camera/library, useful-detail and memory acceptance remain gates.
No merge, push, cloud deployment, Production mutation or billing change.
Main and deployed Production are separate baselines; this candidate is not live.
See `MULTI_PHOTO_CHECKLIST_V1_CANDIDATE.md` for compatibility and limits.

## Cleaner Checklist Completion UX — local integration candidate (2026-10-12)

Approved checkpoint `897b423` selectively ported from Production-compatible main.
Saved draft and submitted receipt are distinct; incomplete submit reveals existing
requirements before confirmation, while ready drafts retain explicit confirmation
and server-authoritative acknowledgment. A narrow reviewed guard removes stale
pending guidance after success. Backend/capabilities/autosave/photo transport and
manager completion are unchanged. No V2 RC or unrelated WIP imported.
Local synthetic comparison and isolated security evidence are packaged; authenticated
isolated backend and physical iPhone/PWA validation remain gates, including an
unresolved extra WebKit worker-update test. No merge, push, deploy or Production
data access/mutation. See `CLEANER_CHECKLIST_COMPLETION_CANDIDATE.md`.

## Issue #76 — Compact Lifecycle V0 (released 2026-10-04)

Presentation slice from `0b1dff1`: compact five-stage strip on Jobs
and Dashboard Next 48 hours, using only already-loaded Job/Offer evidence and
the existing lifecycle projection. No per-card reads, backend or business-rule
changes. Missing Offer history is unknown-past; filtered-empty Dashboard Offers
never prove skipped. Text/symbols plus accessible descriptions supplement color.
Attention/recently completed stay unchanged; provenance/archive remain secondary.
Jobs cards omit financial values for operational scanning; unchanged Job snapshots
remain available in Job Detail Financial. Filters, sorting, pagination and scroll restoration are preserved.
Checklist progress remains available in Job Detail. List-level checklist summary
requires an efficient canonical read model and is not introduced in V0.
Existing Sandbox developer lifecycle preview adds Dashboard/Jobs memory-only
synthetic views (10 Jobs); Production excludes the preview/fixtures. No seeding.
Validation: 219 focused, 113 files / 1,237 unit tests, 25 desktop/mobile Playwright,
Production/Sandbox builds, fixture-exclusion check and diff check passed.
Human Sandbox multi-service scan passed. PR #77 integrated by fast-forward;
Production Hosting-only build `5c2e52492331577a7cbdc4aa41a8f1a6b9771b45`
released at `2026-10-04T22:44:58.087Z`, version `6130ee0f019cbff4`.
HTTPS 200, exact build marker and all 13 prepared asset hashes verified read-only.
Rollback Hosting version: `ddd7b28f6ad54828`. No real Jobs opened or mutated;
no Functions/Rules/Storage/index/billing changes. Real operator feedback is pending;
no further visual polish before that feedback. Issue #76 implemented/deployed.
See [review contract](COMPACT_LIFECYCLE_V0.md).

## Issue #74 — Job Detail V1 progressive disclosure (released 2026-10-04)

Presentation-only release from baseline `230c6b3`: compact service context,
unchanged rail/checklist/attention and existing primary intent remain visible.
Seven groups plus secondary intents start closed. Intents reveal their original
controls before focus/scroll; no mutation occurs from opening a group. Completed/
archived services retain the historical primary path. All handlers, guards,
provenance and archive confirmations remain intact; no backend changes.
Human IA review approved the hierarchy. Final refinement keeps review attention
text but omits its duplicate button when the primary already opens that checklist;
distinct stale-link controls and Issue actions remain visible and unchanged.
See [inventory and visual-review commands](JOB_DETAIL_V1.md). Validation: 209
focused, 112 files / 1,223 unit tests and 21 synthetic desktop/mobile Playwright
(including keyboard/focus) rerun successfully. Production/Sandbox builds,
exact-SHA Hosting preparation and diff check pass. All 64 original JSX event/
handler bindings are preserved; no backend, authorization or business-rule changes.
Human Sandbox IA smoke and visual/product review passed before release.
PR #75 was fast-forward merged at `71c7642e4fd1bc0b3abd540ee0437851dfa86c90`.
Production **Hosting only** released that SHA at `2026-10-04T21:41:15.492Z`,
version `ddd7b28f6ad54828`. HTTP 200, version/project binding, HTML bundle and
all 13 prepared live file hashes passed; synthetic preview/harness is excluded.
Rollback: Hosting version `88fbcf60d9296982`, build `230c6b3`.
No real Job was opened for QA, no production data mutation or billing change,
and no Functions/Rules/Storage/indexes/secrets deployment. Issue #74 is complete;
no further visual polish is included in this release.

## Issue #71 — Service Lifecycle Rail V0 (2026-10-03)

Released visual slice based on `d1f6a2e`: real Job Detail separates the five
operational stages, saved checklist-item progress, existing next
action and Job financial snapshots. Proven stale/review/Open Issue attention
stays parallel to the rail; existing guards/handlers and backend are unchanged.
Unknown data fails safely, without fabricated progress or a fixture fallback.

Second visual-review refinement uses evidence rather than ordinal history:
past OFFERED requires valid `offeredAt` or loaded Offers; loaded-empty means
skipped, failed/loading/unverified means unknown-past. Past IN_PROGRESS requires
`startedAt`; a COMPLETED Job without it shows skipped. Compact segments retain
accessible state labels without numbered circles or visible position captions.
COMPLETED + READY_FOR_REVIEW displays **Saved checklist / Checklist salvo**,
not pending review: no universal approval receipt is persisted, and the real
Run status remains unchanged. Assignment evidence uses the existing Job/roster.

Final visual refinement preserves the existing **View saved service** primary
path for COMPLETED/archived Jobs, without the five operational-intention grid.
Active states retain that grid and all guards/handlers. Unknown operational
status uses the existing localized missing-value copy (EN/PT/ES); PT shows
**Não informado**. No evidence mapping or lifecycle behavior changes.

Sandbox-only developer visual preview renders fifteen explicitly synthetic,
read-only projections through the same Job Detail. Functions remain billing-gated;
real Run/link reads remain Unknown when unavailable. The guarded create-only
seeder writes DEMO Jobs/references/known children only to the dedicated Sandbox,
never Runs, live capabilities, tokens or photos. PR #73 is merged and Production
Hosting released `230c6b3`; no backend surfaces were deployed. See
[visual contract and validation commands](SERVICE_LIFECYCLE_RAIL_V0.md) and the
Issue #71 Draft PR for Sandbox publication and verification limits.
Validation: 185 focused, 111 files / 1,199 unit, 18 synthetic Playwright
desktop/mobile and 39 seed/build/preparation guards passed. The create-only
Sandbox seed created 30 DEMO records; an exact read-back repeat skipped all 30.
Production builds exclude the synthetic preview/harness implementation.
The six additional evidence cases are memory-only and excluded from seeding;
the original 30-document seed is hash-verified unchanged. No data write belongs
to this refinement. The authenticated Sandbox human smoke passed before the
approved Hosting-only Production release; no real operational QA mutation ran.

## Issue #57 — current-main Sandbox foundation (2026-10-03)

**IMPLEMENTED / HOSTING DEPLOYED / AUTHENTICATED SANDBOX PROVEN.** PR #72 was
reviewed and fast-forward merged from `b1c6c9d` to `6f275ea1baaac86a1aa666a69a8b696d30170fdf`;
the stale V0 branch was not merged. Production Hosting released that exact build
at `2026-10-03T23:10:03.144Z` (version `97664dcdbf4f355b`). HTTPS, version marker,
HTML and all 13 prepared file hashes passed; Firebase remains bound exclusively
to `clean-flow-prototipo`. Rollback: Hosting version `7b59fd2c72347614`, build
`b1c6c9d5404e44ec9e1f6303155d122e569b8083`. Production anonymous browser smoke
passed with no runtime errors, Sandbox data/Auth requests or non-read requests.

Sandbox remains <https://clean-flow-sandbox-irving.web.app>, build `cb102a25`,
without redeployment this round. Spark Hosting, email/password Auth, Firestore
Standard/free-tier `nam5`, existing Rules/indexes and the four-record DEMO baseline
are available. The operator confirmed real manager login, permanent
`SANDBOX · TEST DATA`, baseline and **Back to Production** on 2026-10-03.
Production is <https://clean-flow-prototipo.web.app>; aliases `prod`/`sandbox`
and build-time project/origin binding prevent in-place provider hot-swap.
SDK config remains ignored locally; Sandbox OneSignal/VAPID values remain empty.

**Open Sandbox** is now published in Production for the presentation-only developer
allowlist; its exact link/rendering is covered by synthetic focused tests and the
verified live bundle. No authenticated Production QA was performed. Environment
navigation grants neither ManagerAccess nor Dev Center authorization. Privileged
Dev Center stays server-authorized/fail-closed; Functions/Storage and remote demo
mutation, public capability/photo workflows remain **BILLING-GATED** in Sandbox.
There is no Production fallback. No Functions/Rules/Storage/indexes/secrets were
deployed this round, no billing enabled and no real data copied or mutated.

Cleanup hardening is merged and emulator-proven, **not cloud-deployed**: exact
document `createTime`/`updateTime` equality is required; surviving Job children
protect references transitively. Missing/malformed metadata and unknown/deeper/
orphaned history preserve batches; untouched, unreferenced batches still clear.
V1 does not lock against new references created after planning. **Pause manual
Sandbox editing during clear/reset**; no distributed locking is implemented.
Final validation: 56 focused, 107 files / 1,082 unit, 19 isolated cleanup and
78 security tests, 21 build/preparation guards, Sandbox/Production builds and
exact-SHA Hosting preparations, syntax and diff checks passed. See
[Sandbox boundary](SANDBOX_ENVIRONMENT.md), merged PR #72 and completed Issue #57.

## Issue #56 — Weekly Close V0 selective port (2026-10-03)

Branch `feature/weekly-close-v0-current-main-2026-10-03` selectively ports the
validated older implementation onto `ff14c2b`; the old branch is not merged.
Manager-only `/weekly-close-preview` is read-only, with one visible
**Weekly close · Preview** entry in Payouts. Back returns to Payouts and clears
the deep-link route. The port is approved for Hosting-only release; deployment
evidence is recorded in PR #70. It groups
REAL, non-archived COMPLETED Jobs by saved Client identity and Monday–Sunday
service date, using Job price snapshots and explicit known subtotals. Paid
payout proof requires a unique reciprocal single-Job link, matching amount,
cleaner/organization and valid paid timestamp. Team/v2/batch ambiguity remains
UNKNOWN; no client payment or invoice status is inferred. Server-only financial
reads reject cache/pending writes; loads have a 15-second absolute deadline,
retry and stale-response protection. See [data gaps](WEEKLY_CLOSE_V0.md).
Aggregate null totals say Incomplete with known subtotals and existing pending
counts; margin uses only missing monetary inputs. Readiness never implies client
payment. No backend/schema/Rules/index changes or production financial QA.

- **Updated:** 2026-10-01
- **Repository:** `main` remains the release source of truth. Manager Fast
  Path V2 (`5f14d63`) is deployed; the earlier photo-diagnostics and
  Cleaner-language release (`766883b`) remains deployed.
- **Production:** Firebase project `clean-flow-prototipo`; live app at
  <https://clean-flow-prototipo.web.app>.

## Current pilot phase

CleanFlow is in a real, gradual Gabi pilot. Gabi uses it for real Jobs while
still keeping her existing operational source in parallel. CleanFlow is not yet
the sole system of record for upcoming work. The immediate goal is learning and
adoption: reduce double entry, represent upcoming work reliably, observe a real
cleaning end to end, and agree with Gabi on an explicit pilot exit criterion.

## Production baseline

- The P0 manager authorization boundary is live. Direct manager access requires
  active organization `MANAGER` membership; the two pilot manager memberships
  were provisioned before release. The live manager smoke test passed and
  anonymous protected access was denied.
- Manager Fast Path V1 is deployed to Hosting from `d2f9a98` (2026-09-29):
  Jobs opens the existing creation form directly with local active-Property
  name/address search, an editable 11:00 time default and Property price
  suggestions; Property Directory has local search. The Job payout prefills an
  editable Offer proposal, with manager confirmation required because it may
  be a team total; an existing Offer snapshot remains authoritative. No
  Functions or Rules changed. Gabi has not yet validated this faster flow on
  her device.
- Production release records confirm manager checklist review, report-link and
  completion paths; public cleaner checklist/offer paths; and the approved
  cleaner-offer compensation snapshot. This confirms availability, not that a
  complete real photo-backed cleaning/report journey has succeeded.
- Hosting includes the deployed cleaner name search, Job guest/notes editing,
  manager-preview/manual-copy Property reminder, mobile photo retry target, and
  audited pre-start rescheduling. Rescheduling is deployed with its Rules and
  `rescheduleJob` Function. Any initial Checklist Run locks schedule changes.
- Cleaner Assignment acknowledgment v0 is deployed. The existing public Offer
  link can record a cleaner's attendance
  acknowledgment on the exact current Assignment; managers see awaiting or
  confirmed. Link possession is not identity verification. This does not alter
  Offer/Job/Assignment lifecycle, payment, or start/completion gates, and legacy
  Jobs without a safe Offer-to-Assignment relationship are not retrofitted.
- The review-handoff notification Function is deployed. Scheduled manager
  reminders use FCM; Irving has received a real reminder on a phone. Gabi's
  device-specific display remains unverified. Before the Notification Lab V1
  release, a narrow 2026-09-29 metadata read found four recent checklist-review
  events processed as `NO_ACTIVE_DEVICES` (zero targets), and all ten then-stored
  manager FCM registrations inactive. Recent scheduled reminders also showed
  FCM token invalidations. This confirmed a registration/eligibility blocker
  for those events, not the live permission state of either remote browser.
  Notification Lab V1 was deployed from `b5788e4` on 2026-09-29 with Hosting
  and only `getManagerNotificationDiagnostics`, `reportManagerNotificationHealth`,
  and `sendDeveloperTestNotification`. An approved manager browser loaded the
  lab and reported its current channel health; Gabi's current device state and
  phone display remain unverified. No developer test push has been sent.
  Page-load telemetry is diagnostic only, not an adoption metric.
- OneSignal remains a frozen experiment. Do not resume cutover or delete its
  existing browser integration unless a concrete FCM limitation is observed.
- Required-cleaner-count implementation `b4b35bf` is preserved on
  `hold/required-cleaner-count-2026-09-27`, tested but **not deployed** and
  removed from deployable main. Gabi rejected its hard full-team start gate;
  the held implementation is not approved for release
  (see [DEC-039](DECISIONS.md#dec-039--enforce-a-bounded-required-cleaner-count-per-job)).

## Issue #53 — current-device notification self-test

`47bceeb` was reviewed, integrated into main and deployed on 2026-10-01.
Any active manager can explicitly tap **Enable & test
notifications** beside the existing notification status. Permission is requested
from that tap; denied permission instead shows settings guidance. The flow
refreshes the existing local device UUID's FCM registration before calling
`sendCurrentManagerTestNotification`. Server authority derives from the signed-in
UID, active membership and exact owned registration; no arbitrary token,
registration ID or push copy is accepted.

A fixed visible-capable test uses SDK background display and test-only
foreground receipt handling, without duplicate worker display or operational
reminder changes. A server-owned 60-second cooldown/audit permits just one
changed-token recovery after confirmed invalid-token rejection; ambiguous
outcomes never auto-retry. Delayed passive registration cannot overwrite the
explicit refresh. Results distinguish blocked permission, registration failure,
FCM rejection/acceptance and unknown outcome. Acceptance is not phone-display
proof. Validation passed 118 focused, 845 unit, 66 security and 35 emulator E2E
tests, including five narrow mobile UI checks; build, syntax and diff checks
passed. The owner subsequently confirmed physical test display on a real
installed iPhone PWA and iPad (Issue #53, 2026-10-01); the apparent duplicate
iPhone banners were explained by repeated manual taps. Gabi-device validation
remains pending. No real test push was sent during implementation or release verification. Only
`sendCurrentManagerTestNotification` (ACTIVE) and Hosting were deployed; all 29
previous Function code hashes are unchanged. Live HTTPS returned 200 and all
14 deployed file hashes match `47bceeb`; an anonymous callable request returned
401 without a test attempt. No Rules, indexes, Storage or other Functions were
deployed. Issue #53 remains open for Gabi's explicit real-device test.

## Issue #55 — manager notification reliability (deployed)

`2fbdcdd` and `1d4a8cf` were reviewed, fast-forwarded individually into `main`
and released on 2026-10-01. **Operational real-device delivery is not yet
validated**; Issue #55 remains open.
Public Offer interest and exact Offer-backed Assignment acknowledgment now
create server-only notification events atomically with their first transition.
Interest identity includes the existing Offer creation timestamp so a normal
same-ID re-invite does not collide; timestamp-less legacy receipts remain
conservative without preventing the business response. Acknowledgment identity
includes the exact Assignment and source Offer. Neither path sends inside the
transaction/HTTP response, retrofits direct Assignments, or backfills old events.

Checklist review retains its existing atomic handoff event. Trigger processors
claim one attempt, bound FCM to 15 seconds, audit partial/unknown results, and
never retry ambiguous outcomes or switch providers. Five-second, transactional
invalid-token cleanup compares the sent token/owner/organization to the current
registration; a refresh is not disabled and cleanup failure does not erase the
provider result. Scheduled reminder selection/copy/claims remain unchanged;
only their shared cleanup/recipient helpers are reused. Browser access to
delivery claims remains default-deny. Notifications contain only localized safe
copy, bounded Cleaner/Property display names when applicable, and a normal
authenticated entry link. FCM acceptance is not phone-display proof.
The existing foreground FCM receipt handler now includes the fixed operational
event allowlist, not only the self-test. Normal successful registration attaches
one handler; actual receipts display through the same worker, never from API
acceptance. Sign-out/account changes suppress stale foreground display, while
the existing data-only background worker remains unchanged.
Passive enrollment also checks the originating account before attaching that
receiver. The existing bounded diagnostic sample identifies all three event
types; no new query, reporting screen or telemetry collection was added.
Validation: 295 focused, 934 unit, 78 security/emulator and 35 E2E tests passed;
build, server syntax and diff checks passed. Fixtures used isolated synthetic
demo emulators, not production or the owner's existing local emulator data.
Conservative limitations remain: a crash after claim or an uncertain FCM result
can miss a notification; an outcome-write failure can leave `SENDING`. No
automatic retry/backfill is introduced.

The targeted release deployed `notifyManagersOperationalEvent` first and verified
its ACTIVE revision and intended Firestore trigger before updating `publicOffer`.
Then `notifyManagersChecklistReadyForReview`, `getManagerNotificationDiagnostics`,
`sendTomorrowPlanningReminder` and `sendTodayExecutionReminder` were deployed;
all six Functions are ACTIVE with matching source-archive checksums. All 25
unrelated Function code hashes remain unchanged. Live reminder configuration is
still FCM, 19:00/07:00 in `America/Los_Angeles`. Hosting followed only after
Function verification: HTTPS returned 200, the build marker matched, and all 13
published file hashes matched the build from `1d4a8cf`. No Rules, indexes,
Storage, provider/secret changes or live business/test-push actions were performed.
Next evidence: physical display for first cleaner interest, checklist review
handoff and exact Assignment confirmation, plus the affected manager's explicit
current-device self-test. Provider acceptance or this release alone does not
resolve remote-device delivery.

## Manager Fast Path V2 — deployed

`5f14d63` was integrated into `main` and deployed on 2026-09-29 with targeted
`assignCleanerDirectly`, `completeJobWithoutChecklist`, and `createChecklistRun`
Functions, Firestore Rules, and Hosting. The three Functions were ACTIVE, and
the live HTML/JS matched the approved build in non-mutating smoke checks.

- For an active schema-v2 Job before work starts, a manager can select an active
  Cleaner and create an Assignment directly, without first sending an Offer or
  waiting for an `INTERESTED` response. Existing Offer/interest/Assignment paths
  remain available. Direct Assignment is visibly distinct from Offer-link
  acknowledgment; it does not claim the Cleaner confirmed attendance.
- A manager can explicitly complete an eligible `ASSIGNED` or `IN_PROGRESS`
  Job without a checklist only when no initial Checklist Run exists. The
  server checks the Job and Run together and records `completedAt`. Once any
  Run exists, completion remains through saved checklist handoff, manager
  review, and approval; the no-Run action cannot bypass it. Completed Jobs
  cannot start a new Run. Completion does not mark payment or payout paid.
- An assigned-cleaner reminder can optionally include a checklist link in the
  same manager-reviewed message. Preparing it creates the initial Draft Run if
  needed and issues a capability for the selected Cleaner before Copy or Open
  in WhatsApp is enabled. The manager still sends manually; no delivery state
  is recorded. Only one checklist capability is active per Run. Issuing a link
  for another Cleaner or replacing an existing one invalidates the prior link,
  so this is a limitation for team Jobs, not a multi-cleaner checklist workflow.
  Gabi confirmed that one assigned Cleaner can own the checklist on a two- or
  three-Cleaner Job; simultaneous checklist editing is not needed for this
  pilot ([DEC-042](DECISIONS.md#dec-042--one-assigned-cleaner-owns-the-pilot-checklist-on-team-jobs)).

These behaviors still require Gabi/cleaner real-use validation. Deployment
does not establish that the unresolved mobile photo failure or the complete
photo-backed journey is fixed.

**Checklist recovery deployed (2026-09-29):** real pilot evidence exposed
a DRAFT manager-copy error and a stale cleaner capability after a same-Cleaner
Assignment was removed and recreated. The saved Run remained DRAFT; the
capability's context revision no longer matched the Job. The released flow
distinguishes DRAFT from READY, guides explicit link reissue without losing
saved work, and allows a manager to explicitly abandon an optional DRAFT and
complete the eligible Job while preserving draft/evidence/history.
READY Runs still require normal review/approval. The real incident Run was not
altered during release; Gabi's device/workflow outcome remains unverified.

## Approved communication release

The WhatsApp click-to-chat handoff is integrated into deployable main for
manager-created Cleaner Offers and assigned-cleaner reminder previews. It uses
the existing reviewed message text, opens a prefilled draft for the manager to
manually send, and creates no sent/delivery state. It and Assignment
acknowledgment were deployed from `2630f7a` on 2026-09-27: only `publicOffer`,
Hosting, and the narrow server-owned acknowledgment-field Rules guard. The
existing roster path remains intact without required-count gates. HTTPS,
invalid-token behavior, Function ACTIVE state, and build/asset hashes passed
non-mutating smoke checks. Gabi/cleaner acknowledgment and actual WhatsApp
launch/manual-send behavior remain unvalidated. No WhatsApp API or automatic
sending is involved.

The Cleaner preferred-language boundary is deployed with `publicOffer`,
`publicChecklist`, and Hosting from `766883b` (2026-09-28), awaiting real
Gabi/cleaner validation. Generated Offer/reminder text and initial public
Offer/Checklist locale use only the allowlisted Cleaner preference, falling
back to English when missing or invalid; manager UI language remains
independent. Public projections include only the language code, and Property
free text remains verbatim.

## Real-use evidence

- Gabi has created real Jobs in CleanFlow. Selected real Properties from her
  Notion Property Directory were imported after explicit selection and preview;
  obvious duplicate Property records from that import were reconciled while
  preserving operational history. The broader upcoming-Job/Cleaner and
  system-of-record transition is incomplete. Do not describe the import as
  either “none” or a completed migration.
- Real cleaners have opened checklist links and entered checklist data. This is
  real use, but not proof of a reliable complete journey.
- A reported client-report “no longer available” incident has no confirmed
  cause: narrow reads found recent capabilities active and report requests
  succeeding, but did not identify the failed client request. The report UI in
  `main` now distinguishes permanently unavailable links (HTTP 404/410) from
  retryable load failures and warns before replacing an active shared link.
- The cleaner checklist supports JPEG, PNG, and WebP up to the current 5 MB
  limit; HEIC/HEIF is unsupported and the UI explains the supported formats.
  Token-free photo failure diagnostics are deployed, but the real mobile
  photo-upload failure remains unresolved. Do not claim resizing, retry
  guidance, or diagnostics resolved it.
- Irving's scheduled FCM receipt is confirmed; Gabi's reminder delivery remains
  a separate device/registration validation question.
- Astra read-only Runs A, D, and E and the Project X-Ray review are candidate
  audit evidence preserved in Issue #27. They are **not** a consolidated,
  approved implementation plan.

## Issue #49 — diagnostics UX (deployed)

`8003f72` was fast-forwarded into `main` and deployed to Hosting only on
2026-09-30. It adds a diagnostics-only 1600px maximum shell, responsive
page/operation summaries, full-width Events
and visit waterfall, and shortened identifiers with full-value tooltips.
Other screen widths, telemetry queries/aggregation, and Issue #48 behavior
are unchanged. The existing shared scroll-to-top control is now reused by
Diagnostics and Dev Center at 600px; existing mounts retain 400px. It respects
reduced motion and keeps localized accessible labels. The observed `600.00 s`
success outlier is preserved exactly; its cause remains a separate investigation.
Local validation passed 690 unit and 27 emulator E2E tests, including EN/PT/ES
at 2560, 1920, 1440, 768 and 390px widths; desktop Events fit without horizontal
scrolling and all sizes avoid page overflow. Build and diff check passed.
These are Chromium/local-fixture checks, not real-device proof. Live HTTPS,
version marker and HTML/JS/CSS/worker hashes match `8003f72`; the anonymous
diagnostics route renders sign-in without overflow at desktop/mobile widths.
Signed-in live Diagnostics/Dev Center layout and scroll interaction remain
unverified: entering the shell can automatically write notification health or
refresh FCM registration, which the zero-production-write release forbade.
No Functions, Rules, indexes, Storage, telemetry semantics, or #48 behavior changed.

## Issue #50 — photo validation diagnostics (deployed)

`bdd88e1` was fast-forwarded into `main` and released on 2026-09-30 to only
`publicChecklist`, ACTIVE revision `publicchecklist-00007-qur`. Its deployment
fingerprint matches the reviewed source; the other 28 Functions are unchanged.
Token-free endpoint checks returned bounded 404s; app HTTPS returned 200.
Server-only allowlisted reasons now distinguish body/type/signature failures
from later capability/context rejection. Browser reason injection is denied;
public errors, authorization, 5 MB limit, accepted formats and retry behavior
are unchanged. No Hosting, Rules, indexes or Storage rules were deployed.

The two correlated iPhone failures declared JPEG/1–3 MB and failed before
Storage/metadata. **Root cause is NOT YET DETERMINED; no upload fix was deployed.**
The server `up_to_1mb` bucket includes zero bytes. Synthetic camera/library
roundtrips preserved all 2 MiB through mobile Chromium and local
emulator-equivalent parsing, not production Safari. WebKit was unavailable.
Release validation passed 146 focused, 739 unit, three focused security and
three photo browser tests, build, syntax and diff check.

Next real failure protocol (not executed): preserve its visible diagnostic code
and approximate time; do not unnecessarily replace/revoke the link. With explicit
read authorization, query only correlated bounded browser/server diagnostics,
retrieve `validationReason`, distinguish body/signature from context failure,
and only then design a fix. If the attempt succeeds, record non-reproduction,
not an invented root cause. No production photo was uploaded or inspected
during this release.

## iOS Safari transport hotfix — branch prepared, not deployed

Fresh Gabi evidence on 2026-10-01 exposed two iOS/Safari failures that share the current root Service Worker boundary: the installed/Home Screen and direct Safari app path can fail with `FetchEvent.respondWith ... TypeError: Load failed`, while a cleaner's required photo upload failed again with diagnostic code `3EEF8A37`. Current CleanFlow sends the selected disk-backed `File` directly as the PUT body and the root worker re-fetches every request with `respondWith(fetch(event.request))`.

A current WebKit regression report for Safari/iOS 26.x documents disk-backed `File` bodies arriving empty when serialized through affected Service Worker/network paths, while reading `file.arrayBuffer()` and sending a fresh in-memory `Blob` succeeds. The focused branch `hotfix/ios-safari-transport-2026-10-02` therefore makes two deliberately small transport changes: materialize the already-bounded <=5 MiB checklist photo into a fresh in-memory Blob before PUT, and remove the root worker's network-only fetch handler so normal browser networking handles requests directly. The dedicated Firebase Messaging worker is unchanged. Tests were added for the in-memory Blob contract. This branch is **not deployed and not yet claimed production-proven**; it still requires the normal test/build/diff gate and a real Safari/iPhone validation.

## Unresolved blockers / validation

- Issue #48 manager-access recovery (`d5342e8`) is merged into `main` and
  deployed to Hosting only (2026-09-30). HTTPS and live HTML/JS/CSS/worker
  hashes match the release. Entry now
  requires an explicit server membership read with a seven-second deadline,
  one automatic retry, and localized retry/offline feedback. Unresolved
  verification can recover on pageshow, visible resume, or online events;
  stale attempts cannot change access and realtime revocation is retained.
  A bounded session-local diagnostic trace excludes account/operational data.
  Validation passed 32 focused, 677 unit, 60 security and 11 E2E tests,
  including mobile offline reload/recovery. Live signed-in smoke was deferred
  to avoid automatic health/telemetry and push-registration writes; the
  isolated mobile browser smoke was inconclusive due to tool timeouts.
  Issue #48 remains open pending real installed-iPhone launch/resume and
  network-interruption checks. The indefinite cache-only listener path is
  confirmed; the precise iOS transport failure remains unverified.
  **2026-10-01 recurrence:** the manager-access gate hung again on installed
  iPhone PWA and desktop Safari. The original recovery is not sufficient.
  `edc71c4` was fast-forwarded into `main` and released to Hosting only on
  2026-10-01. It fixes a reproduced
  lifecycle-churn defect: repeated signals could replace a stalled attempt and
  continually reset its seven-second watchdog. An 18-second absolute outer
  window now survives retries; in-flight signals are suppressed, and expiry
  exposes stable Try again / Sign out until a manual retry. Server-only
  authority, cache rejection and realtime revocation remain intact. Two new
  allowlisted stages join the existing max-30 session-local trace. Live HTTPS
  returned 200; the build marker and all 14 deployed file hashes match
  `edc71c4`. No Functions, Rules, indexes or Storage were deployed. The defect is
  confirmed in synthetic tests, not proven to be the sole real Safari cause.
  Hotfix validation passed 44 focused, 769 unit and 30 emulator E2E tests,
  build, syntax and diff checks, including both mobile recovery E2E tests.
  Mobile Chromium kept recovery controls stable through 24 seconds of lifecycle
  churn. Issue #48 remains open for real installed-iPhone/PWA and Safari retest;
  no signed-in production smoke was attempted, avoiding automatic registration
  and telemetry writes.
- Capture the real photo-upload failure stage and safe error details, then
  observe one real cleaning through saved checklist, required evidence,
  manager review, report use, and completion. Until then, the full pilot flow
  is not proven reliable.
- Photo diagnostics correlate bounded browser/server stages and outcomes
  without checklist tokens or file contents. Browser-side evidence cannot be
  delivered while offline. Two captured iPhone requests failed server validation
  before Storage; the precise branch and cause remain unknown pending another
  real capture with the now-deployed #50 reason diagnostics.
- Reduce double entry by reconciling upcoming work against Gabi's authoritative
  source. Define an explicit pilot exit criterion with her; do not assume the
  parallel-use period ends automatically.
- Validate Gabi's FCM device registration/delivery separately from Irving's
  successful reminder receipt. Do not force-run reminders or send test pushes.
- The owner report is a product hypothesis with external interest, not a
  roadmap commitment. Test value by using reports with owners and observing
  whether they value/open them.
- If Gabi is blocked in real work because a Checklist Run was created before a
  schedule change, revisit the current rescheduling lock with the smallest safe
  change. Otherwise keep the lock.
- Legacy and Assignment-aware Job paths are maintenance debt, not a reason for
  immediate cleanup. Before migration/removal, inventory real records, verify
  backup, identify history/monetary dependencies, and validate real operation
  for a short period.
- Consider resizing only if captured errors point to size/format; add more
  owner-report photos only after one-photo reliability; revisit capability
  consolidation before adding another link type. Do not treat these as current
  implementation tasks.

## Compatibility cleanup V1 (#52) — deployed

`1d835a9` was reviewed, fast-forwarded into `main`, pushed, and released on
2026-10-01. It preserves legacy Cleaner history while adding deduplicated v2
roster queries with the existing history windows, batched Dashboard roster-name
resolution, unarchived REAL scorecard totals with a separate archived scheduled
count, and archived-Job public Offer denial without mutation. Assignment
acknowledgment remains archive-denied.

Only three collection-scoped Cleaner-history indexes, `publicOffer`, and
Hosting were deployed. All three indexes were verified `READY` at
08:35:59 UTC **before** either application surface was released. Production
query-shape probes using a nonexistent Cleaner returned HTTP 200 with no
records. `publicOffer` is ACTIVE at `publicoffer-00010-luv`; the other 28
Functions are unchanged. HTTPS, version marker and HTML/JS/CSS/worker hashes
match `1d835a9`; an unknown synthetic Offer token returned bounded 404.

Validation passed 66 focused and 757 unit tests, 62 security tests plus one
isolated emulator history-query probe, build, syntax and diff checks. Archived
Offer GET/POST/acknowledgment denial and non-mutation were tested synthetically.
Signed-in live Dashboard/Cleaner History UI smoke remains unverified to avoid
automatic push-registration/diagnostic writes; #52 remains open for that check.
No Rules, Storage rules, unrelated Functions, operational data,
migration/backfill, Workspace/visual, photo, notification, or manager-access
changes were released.

## Deployment holds

- **Required cleaner count (`b4b35bf`):** implemented/tested and preserved on
  `hold/required-cleaner-count-2026-09-27`, not in deployable main or production.
  Reviewed **KEEP AS-IS** technically before Gabi's product decision. Gabi
  rejected the hard full-team start gate. Do not reintegrate or deploy this
  held implementation as-is; any nonblocking team-capacity policy requires a
  separate bounded design and review.
- No OneSignal reminder-provider cutover is approved. FCM remains the scheduled
  reminder default.

## Pilot Evidence Gate

Pilot learning/adoption, not feature count, is the optimization target
([DEC-040](DECISIONS.md#dec-040--pilot-evidence-gate)). Build
now for a real production blocker, a direct repeated Gabi workflow need, or a
validated requirement with a bounded implementation. For hypotheses, run the
cheapest useful experiment first; park speculative expansion until real-use
evidence supports it. Keep necessary privacy/security boundaries; do not weaken
them to ship faster, and do not add proactive hardening without a concrete
failure or risk.

An implementation review does not validate a product rule. Track
**implemented**, **deployed**, **validated by Gabi**, and **proven in real use**
as distinct states.

Manager page-load events remain useful diagnostics but do not measure adoption
or product success. Pilot Evidence V0 is available as the one-cleaning
[observation checklist](PILOT_OBSERVATION_CHECKLIST.md) and the local,
read-only `scripts/pilotScorecard.mjs` aggregate command. Example:
`node scripts/pilotScorecard.mjs --project <project-id> --from YYYY-MM-DD --to YYYY-MM-DD [--expected-jobs N] [--allow-production-read]`.
Active totals include only unarchived Jobs with explicit
`dataProvenance: REAL`; archived REAL Jobs scheduled in the period are counted
separately. Absent/UNKNOWN and DEMO Jobs are excluded. Timestamp events use UTC
dates, while `scheduledDate`
uses its stored date-only value. Completion requires `completedAt`; older
completed Jobs without it cannot be dated. Report opens are not recorded, and
report-link replacement history is not fully measurable. The command was not
run against production while implementing this slice; it performs reads only
and requires the existing Application Default Credentials plus an explicit
production-read acknowledgement for `clean-flow-prototipo`.

Manager Async Operation Telemetry V2 (#45) is deployed.
It records six allowlisted Job Detail read operations per random page visit in
append-only, manager-authorized diagnostics; the existing page-load events
remain unchanged. The internal load-times view adds bounded operation summaries
and a visit waterfall. These are latency diagnostics, not an adoption or formal
time-to-actionable metric. Authenticated real-user recording has not yet been
verified; deployment alone does not diagnose Gabi's loading experience.

Experiment before building persistent Cleaner Hub/My Jobs, owner-as-customer or
report-value assumptions, iCal versus AI intake, and deeper team-Job execution.
Park advanced financial/payroll and invoice/payment architecture,
payout-provider research, marketplace/network, broad AI assistant, and
speculative integrations.

Current evidence priorities:

1. Capture the real photo failure and complete one observed real cleaning.
2. Reconcile upcoming work and agree the pilot exit criterion with Gabi.
3. Validate Gabi's FCM reminder delivery and the V2 direct-assignment,
   optional-checklist, and bundled-reminder workflow after an approved release.
4. Test the owner-report hypothesis and gather only the scorecard signals
   needed to evaluate adoption.

## Issue #61 — bounded Dashboard recovery (not deployed)

Issue #61 Dashboard recovery is implemented locally, not deployed: each load
has a 20-second deadline, then the existing localized error/Refresh action.
Retry starts a fresh generation; late responses, view changes and unmount cannot
publish stale data. Resume events check, never renew, the deadline. Synthetic
stalls cover initial reads, Offers, Issues and Cleaner names. The incident's
specific pending read is unproven: existing telemetry records completed loads
only and has no Dashboard stage events. Authorization/data semantics are unchanged.

## Fresh-session resume

Issue #64 Job Detail Intent Layer V0 is implemented only on
`feature/job-detail-intent-layer-v0-2026-10-02`, not deployed/integrated. It adds
one suggested next step and five visible intentions to the existing Job Detail,
using current forms, reminder preview, Run-open and completion confirmation.
Schedule/Run locks and backend rules are unchanged. Draft PR #63 remains separate.
Synthetic visual checks: `npx playwright test --config playwright.job-intent.config.js`.

1. Read this checkpoint, then the active GitHub Issue.
2. Read only the relevant source-of-truth docs and current implementation.
3. Prefer current code, deployment records, and recent pilot evidence over
   stale issue text or chat memory.
4. Preserve `.maestri/`, the Issue #36 import-preview stash, and local real
   export files. Do not access or alter production unless explicitly scoped.
