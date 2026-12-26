# Billing Statement V0 — design

Status: the first screen exists (step 2 of the build plan). It is built from the
records each time it opens: nothing is stored, numbered, sent or marked as paid.
Everything about issuing, payments and corrections below is still a proposal,
and answers DEC-020, DEC-026 and DEC-028 only as such.

## What the first screen does

- **Opens** from a client in the Weekly Close, on the dates being closed, and
  from the client's page, on the last closed week. Back returns to where it was
  opened.
- **Shows the sheet the client will read**: the services of each house, a
  subtotal when a house has more than one, and the total. The amounts follow the
  Weekly Close rules, and a test keeps the two totals equal. An hourly line uses
  the rate saved on the Job and the hours the manager approved.
- **Says what it leaves out.** A completed service with a missing amount, or one
  already due that nobody completed, is listed with what it misses and opens
  with one tap. Until then the ways to send are off, unless the manager chooses
  to continue without them.
- **A missing address does not hold it.** The house appears by name, and the
  screen says which ones have no address.
- **Leaves by the manager's hand**: a WhatsApp message with the text ready, a
  PDF (the phone's share sheet, or a download on a computer), or copied text.
  The three and the screen come from one document (`statementDocument.js`), so
  they cannot disagree. The PDF is written in the browser, without a library.
- **Language** of the statement is chosen apart from the manager's own. The
  company's name is remembered on that device only; the note is for that
  statement only.
- The client never sees codes, notes, cleaners or what they are paid.

| File in `src/features/billing/` | What it holds |
| --- | --- |
| `billingStatementModel.js` | Which services enter, their amounts, and why one stays out |
| `statementDocument.js` | The words and numbers the client reads, and the message |
| `statementPdf.js`, `deliverPdf.js` | The PDF, and how it leaves the device |
| `clientStatementService.js` | The reads, and the company's name on the device |
| `ClientStatementPage.jsx`, `StatementSheet.jsx` | The screen and the sheet |

## What the manager does today

- Two clients are billed weekly. For one, the manager builds a table of the
  week's services and sends it by WhatsApp; for the other, a PDF by email.
- A third client pays through the short-term-rental platform. The manager
  reconciles each payout against the platform and her bank account, by guest
  name, every week.
- Cleaners are paid weekly, on a fixed weekday. That is the existing payout
  flow and stays separate (DEC-028).
- Most services are fixed-price turnovers in a fixed daily window. One client
  pays by the hour, so the start and end time matter. Post-construction and
  move-out cleanings have no time limit.
- When a house is far dirtier than normal, the manager tells the client, sends
  photos and charges an extra amount, chosen case by case today.

The statement must show, per service: address, service date and total
charged; an **additional fee** with its reason when there is one; and, for an
hourly client, the hours.

## Proposal

One **Statement** per client per service period (normally Monday–Sunday,
the same week as the Weekly Close). It is built from data the app already has.

| Statement field | Source today | Gap |
| --- | --- | --- |
| Services | completed, non-archived Jobs of the client in the period whose Property still belongs to the client | none |
| Address | `Property.address` | some Properties may have none → only the name is shown |
| Date | `Job.scheduledDate` | none |
| Fixed price | `Job.clientPrice` (defaults from `Property.defaultClientPrice`) | missing price → "needs review" |
| Hourly rate | `Job.billing.hourlyRateCents` | none |
| Hours | the hours **approved by the manager** on the Job | none; never inferred from checklist timestamps (DEC-027) |
| Additional fee | new `Job.billing.additionalFees[]` = amount + reason (+ optional report photos) | new |

### Lifecycle

`DRAFT → ISSUED → SENT → PAID / PARTIALLY_PAID`, with delivery and payment as
separate dimensions (DEC-020):

1. **Draft** (exists) — built live for a client and period. Lines with a missing
   price, rate or unapproved hours are listed apart and hold the sending.
   Nothing missing is shown as zero.
2. **Issued** — the manager reviews and issues. The lines and totals are frozen
   with a number (`CF-2026-0001`). Later price or Property edits never change
   it. Each Job can be on only one issued statement.
3. **Sent** — the manager sends it herself, the same way as the client report
   (DEC-051): a revocable private link plus a ready WhatsApp message, or the
   print/PDF view attached to her own email. No paid email service.
4. **Paid** — the manager records each payment received (amount, date,
   method). Partial payments add up; a replayed receipt counts once; the
   balance is derived, never typed.
5. **Corrections** — an issued statement is never edited. The manager voids
   it (with a reason) and issues a corrected one; its payments move with it.

### Platform-paid client

That client receives no statement. V1 adds a **reconciliation list** for the
period: each completed service with its guest name and the expected amount,
which the manager marks as received when the platform payout arrives. This
replaces the weekly side spreadsheet without connecting to the platform.

## Decisions for the manager (before building)

1. **Name of the extra charge** shown to clients. Proposal: "Additional
   cleaning fee", with the reason under it.
2. **Rule for the extra charge**: free amount per case (today), or presets
   (e.g. light / heavy) she can adjust.
3. **Hourly clients**: who records start and end (cleaner in the checklist,
   then the manager approves, or only the manager); minimum hours; rounding
   (exact minutes or up to 15 min); whether a team of two counts double hours.
4. **Taxes**: none on the statement (current practice), or a sales-tax line.
5. **Payment terms** printed on the statement (e.g. "due on receipt").
6. **Pilot client**: one of the two weekly-billed clients (fixed price),
   before the hourly client.

## Build plan (after the decisions)

1. Billing fields on Job and Property, editable in Job detail (fee + reason,
   hours approval). Server-validated; only managers write.
2. Statement draft screen per client and period. **Done**, with the message and
   the PDF, before any of the server work.
3. Issue + number + snapshot, in one transaction that also marks each Job as
   billed (no double billing).
4. Private statement link and print view, reusing the client report link.
5. Payments received, balance, and the reconciliation list for the
   platform-paid client.

Each step ships separately, behind the manager screen only; client-facing
links start with the pilot client.
