# CleanFlow Design System (definitive UI V1)

Status: implemented in code on branch `feature/definitive-ui-v1` (2026-11-04),
not yet published. Visual direction chosen by Claude from the existing CleanFlow
material; no human approval of the final design is claimed. The operations manager
evaluates the integrated build.

Mode: **Operate** — product UI. Familiar controls, one obvious action per view,
precision over decoration. Light is the reference for the operations manager; dark
is designed with the same roles, not inverted.

## 1. What the system is made of (lineage)

| Source | What it gave | What was left behind |
|---|---|---|
| Design System V2 (2026-10-06) | Role tokens, state system (icon + words + colour), borders not shadows, sidebar / rail / bottom-tabs shell, one page header row | Eyebrow labels, uppercase micro-labels everywhere |
| A · Calm Workspace / Manager Workspace V3 "Operação" | Persistent Services list beside the open Job; decision rail on the right | Three-pane density at 1280 px; the A/B/C switcher |
| B · Attention Cockpit | Home opens on decisions, not metrics; counts as filters | Hero KPI tiles, red/orange for zero values |
| C · Intent First | "Próximo passo" card with one primary action and named secondary intents | Free-text command bar (no backend semantics) |
| Cleaner Hub V1 (approved) | Hub layout and hierarchy, kept intact | Separate "CF" logo, coloured side stripes |
| Visual Studio / Massinha | Confirmation that the manager wants to move/rename/hide areas | Not built: no editor; the shell is data-driven so it can follow |

The rejected C+A hybrid (dense, broken in Sandbox) was not copied.

## 2. Tokens (`src/index.css`, `:root` and `[data-theme="dark"]`)

All components use `--cf-*` roles. Legacy `--color-*` names are aliases of the
roles, so older screens inherit the palette; new code must not use them.

| Group | Roles |
|---|---|
| Surfaces | `canvas`, `surface`, `surface-subtle`, `surface-elevated`, `surface-selected`, `surface-sunken`, `surface-internal` |
| Text | `text`, `text-secondary`, `text-muted`, `text-disabled` |
| Lines | `border`, `border-strong`, `border-input`, `border-selected`, `divider`, `focus` |
| Brand | `brand` (sea green #0e7362 / vivid mint #3ddc97), `brand-hover`, `brand-text`, `on-brand`, `brand-soft` |
| Shell | `shell` (deep sea green #0b3f38 / #0a0a0b), `shell-raised`, `shell-text`, `shell-muted`, `shell-title`, `shell-active`, `shell-active-text`, `shell-line` |
| States | `info-*`, `attention-*`, `warning-*`, `risk-*`, `success-*`, `sandbox-*` (each `bg`, `border`, `text`) |
| Elevation | `shadow-raise` (resting blocks), `shadow-float` (menus, sheets, dialogs only) |
| Loading | `track`, `track-light` (the shape of a list that is still on its way) |
| Press | `press` (its transition), `press-control` 0.96, `press-card` 0.985, `press-icon` 0.88, `tap` (the tint under a finger on a control with no press of its own) |
| Type | `--cf-font` Inter Variable (self-hosted, `@fontsource-variable/inter`), sizes `xs 12 · sm 13 · md 15 · lg 17 · xl 20 · 2xl 26` |
| Space / radius / size | 4-px scale; radius 8/10/14/18; controls 44 (36 small); sidebar 248; rail 88 |

In light, `.cf-app` (manager shell) and `.checklist-public-page` (the pages opened by
link) use a greener canvas (`#e2f1ec`) and border (`#c8e0d8`) so white
cards stand apart. Dark and the cleaner Hub keep the shared values.

The Cleaner Hub maps its `--v2-*` names onto the same roles
(`cleanerHub.css`, "Definitive system alignment"), so cleaner and manager share one
palette in both themes. `.hb-root[data-theme="dark"]` also receives the dark roles.

`src/styles/palette.test.js` reads both themes and fails when a text that people have to
read drops below 4.5:1 on its background. Change a colour there, not in a screen.

### Brand mark

The mark is a home with the light on, inside a soap bubble. It has no letters, so a new
product name does not change it. `scripts/brand/drawMark.mjs` holds the only drawing, in
three levels of detail: the installed icon, the mark beside the name and the browser tab.
`node scripts/brand/writeMark.mjs` writes every file from it, and `BrandMark.test.js` fails
when a file was changed by hand. The cleaner's installed app ("Minha agenda") keeps the same
tile with a calendar in the bubble, so the two icons are never confused on one phone. In a
screen, use `BrandMark`; the place around it sets the size and the corners.

Inter is a deliberate Operate-mode workhorse: it was already the product face and
is now self-hosted, so iPhone, Android and desktop render the same letterforms.

## 3. State language

| Tone | Means | Example |
|---|---|---|
| attention (amber) | Look and decide | Cleaner interested, checklist submitted |
| warning (orange) | Blocked until the manager acts | Today without cleaner |
| info (blue) | Waiting on someone else | Offers awaiting response, reminders |
| risk (red) | A reported problem or destructive action | Open issue, cancellation |
| success (green) | Healthy or confirmed | Assignment confirmed |
| neutral | Nothing to decide | Later Jobs without cleaner |

Rules: state is always icon + words + colour; zero counts are neutral; no coloured
side stripes (detector-enforced); the lifecycle rail uses brand, never a state colour.
The rail's current-status chip (Services and Next 48 hours) reuses the Home colours:
without cleaner = warning, offered = info, assigned = success, in progress = solid
brand, completed = neutral. The chip always has words. The thin segments above it only
show how far the service is; a past stage without proof says so in its title and to
screen readers. The full rail on the Job keeps skipped and unproven stages as open lines.

## 4. Components

| Component | File | Notes |
|---|---|---|
| `Icon` | `src/components/Icon.jsx` | One 24-grid stroke family for manager, Hub and checklist. No emoji. `OperationalIcon` and `HubIcon` wrap it. |
| `AppShell` | `src/components/shell/AppShell.jsx` | Presentation only. ≥1100 sidebar; 720–1099 rail; <720 brand top bar + bottom tabs (Painel, Serviços, Avisos, Mais) + "Mais" sheet. One navigation landmark at a time. The phone top bar is `position: fixed`: iPhones drop a sticky one for some frames when a long page jumps to its top. Account panel always mounted (hidden) so notification health keeps running. |
| Page header | `.cf-page-header` | Title + one context line + actions. No eyebrow. |
| Pulse | `.cf-pulse` + `SummaryCard` | Counts as filters over loaded data, never "total". Horizontal scroll on phones. |
| `ScreenStage` | `src/components/shell/ScreenStage.jsx` | Holds the open screen: a new one starts at the top, Back returns to where the list was left, and each arrives from the side it is on. |
| Back | `useBackHandler`, `useCloseOnBack`, `useBackGesture` (`screenNavigation.js`) | The phone's back gesture runs the Back of what is open instead of leaving the app. A screen with its own Back uses `BackButton` or calls `useBackHandler`; what opens over a screen (sheet, panel, photo) calls `useCloseOnBack`. The browser history has one entry per step back, added before the screen changes, because the phone slides in the picture it took at that moment. So Back leads to that same entry: a new service, opened from any menu screen, returns to it. A link to another part of the same screen goes there without adding a step. |
| App scale | `holdAppScale` (`installEnvironment.js`) | The installed app keeps its scale on a phone: no zoom from a pinch, two quick taps or a small field. A browser tab and the link pages can still be enlarged. |
| Row card | Services, Home, Inbox, directories and payouts | Each row is its own surface card (1 px border, radius 14, 8 px gap) directly on the canvas: one bold name, quiet details. The container has no frame, so cards never nest. On phones the whole card opens it. |
| `DayHeading` | `src/components/DayHeading.jsx` | The title of a day in a list: day, then the date and the count. It stays at the top while its rows scroll under it. `isHeld={false}` is a plain title, for short blocks. |
| `LoadError` | `src/components/LoadError.jsx` | A list that could not load. With rows on the screen it is a notice above them and the rows stay; with none it is the error itself. Both have "Try again". |
| Reading again | `useReturnRefresh` (`returnRefresh.js`), `PullToRefresh` | Home and Services are read again when the person comes back to the app and the last reading is more than a minute old, however short the absence. In the installed iPhone app, pulling down reads Home, the Inbox, any list or a checklist review again; Safari and Android bring their own. What is on the screen stays there meanwhile. The payouts list is the exception when it opens: it starts over, so what was just paid is never seen as due. |
| Late saves | `isStillOpen` (`useManagerNavigation.js`) | A save that ends after the person left updates its record in the lists. It never moves the person nor changes the record that is open. |
| `nameSearchProps` | `src/components/nameSearch.js` | Spread on every search by name: no autocorrect, and Enter only searches. It never submits the form around it, and on a phone it closes the keyboard. |
| `LoadingList` | `src/components/LoadingList.jsx` | The shape of the list that is coming, with its sentence for screen readers. Never a bare "Loading…" where a list will appear, and never a zero before the first answer. |
| `PhoneFold` | `src/components/PhoneFold.jsx` | Fields that wait behind one button under 720 px and are always visible above it. The button says how many filters are on. |
| Block | `.cf-block` | One bordered region with a header. On Home it has no frame: the header sits on the canvas above row cards. Never nested. |
| Decision row | `.cf-queue-row` + `.cf-state` | State chip, title, detail, when, one action. Whole row is the button. |
| Timeline | `.cf-timeline` | Time column + Job; Today / Tomorrow groups. The row follows the Job row, measured by its own column. |
| Job row | `JobRow`, `.cf-job-row` | Time, then property, cleaner, client and type, then the compact lifecycle. Services are grouped by day under a `DayHeading`, so the row shows only the time; without a day title it carries its date. |
| Split workspace | `.cf-split--with-list` | ≥1280 px when the Job was opened from Services: list pane (search, chips, selection) stays beside the Job. |
| Job detail | `.cf-job__head`, `.cf-job__rail`, `.cf-job__sections` | Context head; rail = Next step + interest decision, then `JobDetailOverview` with the stage, cleaner and checklist (sticky, right, when the detail is ≥860 px wide via container query). On phones the next step comes first. Each section is its own card on the canvas, opened by its title row. Rows inside a card use dividers, so cards never nest, and the section title is not repeated inside. |
| Cleaner hours and pay | `JobWorkedTime`, `JobCleanerPay`, `cleanerPay.css` | Hourly Jobs show a hours card that stays open, because approving is an action. Financial lists each cleaner's amount. An adjusted amount always has the "Adjusted" chip with the calculated amount beside it, and Corrections shows before, after and the reason. |
| Next step | `JobIntentLayer` | One primary action; "Mais ações" lists schedule, assignment, reminder, checklist, completion. |
| Interest decision | `InterestDecisionPanel` | One card per interested cleaner with "Confirmar {nome}"; manual assignment as a quiet exception. |
| Notices | `NotificationInbox` | Named "Avisos" everywhere ("Inbox" in English). A place in the menu, so it has no Back. Segmented Todos/Não lidos/Lidos with counts; notice cards with category tile, unread dot + word, time, type-specific primary action, secondary "Marcar como lido". Skeleton while loading, banner on error. A checklist already approved keeps its notice, with a quiet "View checklist". Used by manager and Hub. |
| Checklist review | `ChecklistRunDetail`, `ChecklistAnswers`, `checklistReview.css` | Made to be read at a glance. Head, then the numbers (tasks, photos, to restock), which lead to their part of the page; then what needs attention, the photos, and one closed line per room that says whether all is fine. A room with something to see says how much. Approving stays in a bar at the bottom, always at hand, and asks once more. Two columns from 1000 px, with the answers on the right. A draft lists what is missing only once. |
| Photo viewer | `PhotoLightbox`, `photoGestures.js`, `photoZoom.js` | One viewer for the checklist, the client report and the access photos. The photo comes out of its preview and returns to it. Pinch, double tap, trackpad or the button enlarge it; a swipe changes the photo; pulling down closes. The installed app keeps its own scale, so this is where a photo is enlarged. |
| Record page | `RecordPage`, `recordPage.css` | Property, client and cleaner pages. Name, status and actions come first, then one card per subject with the services beside them on wide screens. Record source and delete stay in a closed "Manage record" area at the end. An archived record shows its restore control near the top. |
| Client statement | `ClientStatementPage`, `StatementSheet`, `clientStatement.css` | The sheet is shown exactly as the client reads it, in the client's language; everything around it is in the manager's. What stays out comes first, in the "sort out" card, and holds the ways to send. On phones the total and the two ways to send are an `.action-bar`; from 1100 px they stay beside the sheet. |
| Form page | `.form-page`, `formPage.css` | Create and edit forms, linking a client, and payout review. One card per subject, with the group name as its title. Long forms use two columns on wide screens, and the fields keep the same order on screen and for the keyboard. Phones use one column, except short pairs such as date and time. A selected payout row gets the brand border. Payment proof offers the camera only on touch devices. |
| Weekly close | `WeeklyClosePreview`, `WeeklyCloseSummary`, `weeklyClose.css` | Reads like a receipt. One card steps the week and picks the client; the next one starts with what the clients were charged, splits it in one bar (cleaners paid, cleaners to pay drawn hollow, the company) and lists the same parts as lines. What is missing is said by name, and no margin is shown with a missing amount. Then one card per client. |
| Period page | `.period-page`, `periodPage.css` | Cleaner agenda. Title with the dates below it, one card for the period, then one card per cleaner. On phones the dates and the filters wait in a `PhoneFold`, so the first cleaner is on the first screen. Without a cleaner, each service is its own card. Rows inside a card use dividers, and the status chips reuse the Job colours. |
| Sign-in | `ManagerLogin`, `SignInScene`, `signIn.css` | The mark as a place: the home with its light on, by day in the light theme and by night in the dark one, where the picture ends in `#000000`. One card holds the task; the problem is said between the fields and the button, in words that tell what to do. The two people who land here by mistake (cleaner, client) are told where to go. No version number and no slogan in the card. |
| Opening | `OpeningScreen`, `startupShell.css`, `index.html`, `agenda.html` | One screen from the icon to the app: the app icon in the middle of the page, in the person's theme from the first paint. The page draws it before React and the session and access checks reuse it, so the mark never moves. Words appear only after 700 ms, and "Sign out" after 5 s. `homeScreenPicture.js` draws the same screen for the iPhone, which keeps it at the moment of installing. |
| Link pages | `PublicChecklistPage`, `PublicClientReportPage`, `PublicClientPortalPage`, `checklist.css` | Cleaner checklist, client report and owner portal. Header on the canvas: brand or badge with the language picker, the title, the property and an icon facts list. One card per subject; instructions, validation and the review state use the info, warning and success tones. The checklist keeps a sticky bar with the progress count, the save state and a filling bottom edge. All rules are scoped to `.checklist-public-page`. |
| Segmented | `.cf-segmented` | Pressed-state buttons, 40 px (44 on phones). |
| Banner | `.cf-banner` | Icon + text, info/risk. |

## 5. Layout and breakpoints

| Range | Shell | Content |
|---|---|---|
| < 720 | Top bar + tabs | 16 px gutter; Job and Notices are the page (no card frame) |
| 720–1099 | 88 px rail | 24 px gutter; Home single column |
| 1100–1279 | 248 px sidebar | Home two columns |
| ≥ 1280 | Sidebar | Services list beside the open Job |
| ≥ 1800 | Sidebar | Home three columns; Services in two columns under each day |
| ≥ 2600 | Sidebar | Root text 18 px (ultrawide desk monitors); the page grows in margin, not card width |

Widths: standard 860, wide 1240, home 1320 (1880 from 1800 px, 2200 from 2600 px), workspace 1600.

Sign-in follows the shape of the window, not only its width: taller than 6:5 the picture is above
the card (full width under 600 px, floating above it), wider than that it fills the screen with the
card on the right, and from 21:10 at 1800 px it keeps its size while the sea goes on beside it. The
button is on the first screen from 320 × 568.

Home columns balance by height (CSS multi-column, `break-inside: avoid`), so a quiet
day and a 28-service week both fill the screen evenly. Block order: needs attention,
ready to review, next 48 hours, recently completed, earnings, this week. Earnings and
the week summary are rendered twice and CSS shows one: after the review queue on
laptops, last elsewhere. Earnings (week and month) reuse the Weekly close model, so
Home and Weekly close always show the same totals. While a service has no amount yet
(hours to approve, missing price) the period shows the known amounts, a "partial" tag
and one note saying what is missing; unknown is never shown as $0.
Ready to review lists the checklists that still wait for approval, read or not: opening one
does not take it off the list, approving does. It shows four and one line with how many more wait.
Needs attention covers the next 14 days. Services without a cleaner further out collapse
into one planning line ("N services without a cleaner after DATE", link to Jobs), and
the Needs a cleaner count turns orange only when something falls inside the 14 days.
Blocks are `position: relative` so screen-reader-only text stays inside them in WebKit.

## 6. Motion

150–220 ms, `cubic-bezier(0.22, 1, 0.36, 1)`; only state changes. `prefers-reduced-motion`
removes animation.

- **The light comes on:** the sign-in picture fades in once, in 600 ms, when it is ready. It is
  the only slower movement. While the password is checked its window shines.
- **Opening:** the mark breathes (5%) only when the app takes longer than 900 ms.

- **Moving between screens:** deeper arrives from the right, Back from the left, the same
  depth in place (`playEntrance`). Beside a list, only the open record moves. When the phone
  already slid the page with the finger, nothing plays again.
- **Press:** a control, card or tab icon gives a little under the finger and lets go with
  it (the `press` tokens). Under a mouse only buttons do, because hover already answers.
- **Hover:** always inside `@media (hover: hover)`, so it does not stay on after a tap.
- **Loading:** the list shape fades in only after 150 ms; a fast answer never flashes it.
- No staggered entrances, no movement without a change of state, no animation library.

## 7. Do not

- Eyebrow/kicker labels above headings in new UI.
- Coloured `border-left` accents on cards or rows.
- Emoji as icons.
- Hero metric tiles or invented totals.
- Cards inside cards; a second header band.
- Showing access codes, prices or other cleaners in cleaner-facing UI.
- Light cards inside the dark theme: every surface uses the dark tokens.
- Translucent fixed bars: lists must not show through them.
