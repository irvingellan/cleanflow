<div align="center">

<img src="public/cleanflow-icon.svg" width="112" height="112" alt="CleanFlow icon: a small house with a lit window, inside a soap bubble">

# CleanFlow

**The whole cleaning day, from the first message to the final payout.**

A realtime operations platform for cleaning and short-term-rental teams.<br>
Designed and built by one developer, in production with a real cleaning business.

[![Engineering checks](https://github.com/irvingellan/cleanflow/actions/workflows/engineering.yml/badge.svg)](https://github.com/irvingellan/cleanflow/actions/workflows/engineering.yml)
![React 19](https://img.shields.io/badge/React-19-0e7362)
![Firebase](https://img.shields.io/badge/Firebase-Firestore%20%7C%20Functions%20%7C%20Auth-0e7362)
![Installable PWA](https://img.shields.io/badge/PWA-iPhone%20%7C%20Android%20%7C%20desktop-0e7362)

[Watch the film](https://cdn.jsdelivr.net/gh/irvingellan/cleanflow@main/docs/media/cleanflow-film.mp4) &nbsp;·&nbsp; [A day in CleanFlow](#a-day-in-cleanflow) &nbsp;·&nbsp; [Architecture](#architecture) &nbsp;·&nbsp; [Engineering](#engineering) &nbsp;·&nbsp; [Run it](#run-it-locally)

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.webp">
    <img src="docs/media/hero-light.webp" width="100%" alt="The manager's dashboard on a laptop and the cleaner's schedule on a phone">
  </picture>
</p>

<table>
  <tr>
    <td align="center"><strong>3,500+</strong><br><sub>automated tests</sub></td>
    <td align="center"><strong>75</strong><br><sub>Cloud Functions</sub></td>
    <td align="center"><strong>3</strong><br><sub>languages</sub></td>
    <td align="center"><strong>135+</strong><br><sub>merged PRs</sub></td>
  </tr>
</table>

</div>

## A day in CleanFlow

Small cleaning companies run on message threads, spreadsheets and memory. CleanFlow turns that into one workflow shared by the manager, the cleaners and the clients.

<p>
  <a href="https://cdn.jsdelivr.net/gh/irvingellan/cleanflow@main/docs/media/cleanflow-film.mp4">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/tour-still.webp">
      <img src="docs/media/tour.webp" width="100%" alt="Eighteen seconds of CleanFlow: a pasted message becomes three services, a cleaner accepts an offer, photos are reviewed and the week is closed">
    </picture>
  </a>
</p>

<div align="center"><sub>Real screens, fictional data. <a href="https://cdn.jsdelivr.net/gh/irvingellan/cleanflow@main/docs/media/cleanflow-film.mp4">Watch the full film</a>: 52 seconds, with sound.</sub></div>

### A message becomes a booked job

Clients write the way people talk. Paste the message and CleanFlow finds each house, date and time, fills in the usual prices and waits for one confirmation. A small parser reads it right in the browser, in three languages. No AI model is involved, the text is never sent or saved, and door codes and phone numbers in it are ignored.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/paste-dark.webp">
  <img src="docs/media/paste-light.webp" width="100%" alt="A client's message with the houses, dates and times highlighted, next to the three services created from it">
</picture>

### The first yes wins

Send one offer to several cleaners. The first to accept gets the job, and the server decides it inside a single database transaction, so two people tapping at the same moment can never both win. Everyone else sees that the spot is taken.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/offer-dark.webp">
  <img src="docs/media/offer-light.webp" width="100%" alt="Three phones: the offer, the cleaner who got the job, and another cleaner told that the job is already filled">
</picture>

### The photos are the proof

The cleaner goes room by room, ticks the list and photographs the result. The manager reviews everything on one screen and approves it. The client gets a clean report at a private link that can be revoked at any time.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/proof-dark.webp">
  <img src="docs/media/proof-light.webp" width="100%" alt="The cleaner's checklist with photos, the manager's review screen and the client's cleaning report">
</picture>

### The week is ready to close

Client charges, cleaner payouts and margin, added up by week and by client. A job with a missing price is flagged, never counted as zero. CleanFlow keeps the record; it never moves the money.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/week-dark.webp">
  <img src="docs/media/week-light.webp" width="100%" alt="The weekly close: completed services, client charges, cleaner payouts, what is paid, what is outstanding and the margin of each client">
</picture>

## What each person gets

| The manager | The cleaner | The client |
| --- | --- | --- |
| A home screen that puts the next decision first | An app installed from the browser, with push notifications | A cleaning report with photos |
| Offers, direct assignment and replacement | Schedule, offers and a one-tap answer | A private page with coming cleanings and past reports |
| A weekly agenda per cleaner, ready for WhatsApp | Checklist, photos and access instructions for each house | No account and no password |
| Hours and pay adjustments to approve | Their own hours and days off | Three languages |

## Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/architecture-dark.webp">
  <img src="docs/media/architecture-light.webp" width="100%" alt="The manager app, the cleaner app and the private links all go through 75 Cloud Functions, which check who is asking and what they may do, run the state machines and decide in one transaction. The Functions write to Firestore and Storage and send push notifications. The two apps can also read Firestore live, within the security rules.">
</picture>

- **The server holds the trust.** A private link never touches the database: every request goes through a Function that checks what that link is allowed to do. A cleaner can read only their own agenda, and everything they send goes through a Function too. The rules deny whatever they do not list.
- **Explicit state machines** drive services, offers and assignments, instead of loose flags in the interface.
- **Layered features** (`ui → hooks → services → provider`) keep the business rules testable without Firebase.
- **Two entry points**, manager and cleaner, with everything else loaded on demand, so phones download only what they use.
- **Reads have deadlines.** A realtime channel that stalls on iPhone Safari becomes a handled error instead of a 30-second wait. Production telemetry is what exposed it.

## Engineering

| Practice | How it works here |
| --- | --- |
| **Tests** | 3,500+ unit and component tests, about 200 security tests against the Firebase emulators and 100+ browser tests on Chromium and WebKit |
| **CI** | A pull request runs the suites its changes can affect; every commit on `main` runs all of them |
| **Releases** | A script rebuilds the live version byte for byte, keeps it as an instant rollback, checks CI and the environment of each Function, then deploys |
| **Refactoring** | Planned in phases and landed as small pull requests with no change in behavior: `App.jsx` went from 1,812 lines to 87, `JobDetail.jsx` from 2,511 to 1,225 |
| **Design** | One set of tokens for light and dark, checked from 320 px phones to ultrawide monitors ([`DESIGN.md`](DESIGN.md)) |
| **Privacy** | No real names, addresses, access codes or payments in this repository. Door codes never appear in a notification or a link |

### Built with AI agents, deliberately

I design, review and ship. AI coding agents (Claude Code and Codex) help implement, inside rules the repository makes explicit:

- [`AGENTS.md`](AGENTS.md) and the [AI development playbook](docs/AI_DEVELOPMENT_PLAYBOOK.md) define the limits every agent works within.
- Large changes start as a written plan and land as a chain of small pull requests.
- Changes pass CI and are checked in the running app before a release.

The result is one developer maintaining a production system with the safety net of a team. The film and the pictures on this page are code too: the real screens, animated frame by frame with Remotion.

## Run it locally

```bash
npm install
npm run dev                                 # the app, against the emulators or your own Firebase project
npm test                                    # unit and component tests
npm run test:e2e                            # browser tests on the Firebase emulators
npm run scenario -- weekly-close --watch    # watch a fictional week play out from start to finish
```

## Documentation

[Product](docs/PRODUCT.md) · [Data model](docs/DATA_MODEL.md) · [Workflows and state transitions](docs/WORKFLOWS.md) · [Architecture decisions](docs/DECISIONS.md) · [Design system](DESIGN.md) · [Roadmap](docs/ROADMAP.md)

## Author

**Irving Ellan**, software developer. I built CleanFlow end to end: product discovery with a real operator, design, architecture, implementation, testing and production operations.

**Open to software engineering roles.** [irvingellan.com](https://irvingellan.com) · [LinkedIn](https://www.linkedin.com/in/irvingellan) · [GitHub](https://github.com/irvingellan)
