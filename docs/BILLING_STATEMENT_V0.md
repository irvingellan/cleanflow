# Billing Statement V0 — design

Status: the first screen exists (step 2 of the build plan) and is called
**Invoice** in the app (DEC-062); the code keeps the name *statement*. It is built
from the records each time it opens: the invoice itself is not stored, numbered,
sent or marked as paid. Everything about issuing, payments and corrections below
is still a proposal, and answers DEC-020, DEC-026 and DEC-028 only as such.

## What the first screen does

- **Opens** from a client in the Weekly Close, on the dates being closed, and
  from the client's page, on the last closed week. Back returns to where it was
  opened.
- **Shows the sheet the client will read**: the services of each house, its
  subtotal when there are other houses and it has more than one amount, and the
  total. The amounts follow the Weekly Close rules, and a test keeps the two totals
  equal. An hourly line uses the rate saved on the Job and the hours the manager
  approved.
- **Says what it leaves out.** A completed service with a missing amount, or one
  already due that nobody completed, is listed with what it misses and opens
  with one tap. Until then the ways to send are off, unless the manager chooses
  to continue without them.
- **Asks about a doubtful price, without holding the invoice.** A fixed price equal
  to the usual hourly rate is probably an hourly job typed as fixed.
- **Names what is still to happen** in the chosen dates, because an invoice sent
  in the middle of the week leaves those services for the next one.
- **A missing address does not hold it.** The house appears by name, and the
  screen says which ones have no address.
- **Carries the company**: its logo, or its name, on top, and how to pay below the
  total. They are kept for every invoice. The picture is prepared on the device:
  edges trimmed, background made white, small enough to live in the record.
- **Says when it is due.** The manager picks the weekday the client pays, kept with
  the client, or one date for this invoice only.
- **Takes an additional cleaning fee**, with an optional reason, from here or from
  the service's page. It is part of what the client pays and of the margin, never
  of the cleaner's pay.
- **Sends nothing while the invoice is in doubt**: a charge being typed or saved, jobs
  that could not be read again after a change, or a due date that is empty or past. The
  screen says which.
- **Leaves by the manager's hand**: a WhatsApp message with the text ready, a
  PDF (the phone's share sheet, or a download on a computer), or copied text.
  The three and the screen come from one document (`statementDocument.js`), so
  they cannot disagree. The PDF is written in the browser, without a library.
- **Language** of the invoice is chosen apart from the manager's own. The note is
  for that invoice only.
- The client never sees codes, notes, cleaners or what they are paid.

| File in `src/features/billing/` | What it holds |
| --- | --- |
| `billingStatementModel.js` | Which services enter, their amounts and fees, and why one stays out |
| `statementChecks.js` | The prices worth a second look |
| `statementDocument.js` | The words and numbers the client reads, and the message |
| `statementPdf.js`, `deliverPdf.js` | The PDF, and how it leaves the device |
| `statementLogo.js` | The picture the manager picks, made ready for paper |
| `clientStatementService.js`, `statementRecords.js` | The reads, and what is kept: company, payment day, fees |
| `ClientStatementPage.jsx`, `StatementSheet.jsx` | The screen and the sheet |
| `StatementCompany.jsx`, `StatementPaymentDay.jsx`, `AdditionalFees.jsx` | What the manager fills in |

| Kept in | Field |
| --- | --- |
| `organizations/{org}/settings/statement` | `companyName`, `howToPay`, `logo {data, width, height}` or null, `updatedAt`, `updatedByUid` |
| `clients/{id}` | `paymentWeekday`: 0 (Sunday) to 6, absent when there is no fixed day |
| `jobs/{id}` | `billing.additionalFees[]`: `id`, `amountCents`, `reason`, `addedAt`, `addedByUid` |

Only active managers of the company read or write the three. The Rules check the
shape and the size of the settings.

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
| Additional fee | `Job.billing.additionalFees[]` = amount + reason | report photos |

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

1. **Name of the extra charge** shown to clients. **Answered**: "Additional
   Cleaning Fee", followed by the reason.
2. **Rule for the extra charge**: free amount per case (built), or presets
   (e.g. light / heavy) she can adjust.
3. **Hourly clients**: who records start and end (cleaner in the checklist,
   then the manager approves, or only the manager); minimum hours; rounding
   (exact minutes or up to 15 min); whether a team of two counts double hours.
4. **Taxes**: **answered**, none for now. A sales-tax line may come next year.
5. **Payment terms** printed on the statement. **Answered**: a due date, on the
   weekday each client pays.
6. **Pilot client**: **answered**, one of the two weekly-billed clients (fixed
   price), before the hourly client.

## Build plan (after the decisions)

1. Billing fields on Job and Property, editable in Job detail (fee + reason,
   hours approval). **Done**; only managers write.
2. Statement draft screen per client and period. **Done**, with the message and
   the PDF, before any of the server work.
3. Issue + number + snapshot, in one transaction that also marks each Job as
   billed (no double billing).
4. Private statement link and print view, reusing the client report link.
5. Payments received, balance, and the reconciliation list for the
   platform-paid client.

Each step ships separately, behind the manager screen only; client-facing
links start with the pilot client.
