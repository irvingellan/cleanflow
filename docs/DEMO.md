# CleanFlow demo

A demonstration company with invented data, run as a **second organization** next to the
existing one. Every person, address, phone number and e-mail in it is fictional:
phones use the reserved `555-01xx` range, e-mails use `example.com`, and addresses are in
"Example City, CA 90000".

## Run it locally (no cloud, no cost)

```bash
npm run demo
```

This builds the app, starts the Firebase emulators on ports 22381–22390 with the real
Rules and Functions, writes the demo company and prints where to go:

| Role | Where | How |
| --- | --- | --- |
| Visitor (manager) | `http://127.0.0.1:22386/demo` | "Enter the demo". Each visit gets its own throwaway manager account. |
| Cleaner | The phone beside the manager screen | Already signed in as the demo cleaner. No access code. |
| Property owner | The phone's "Property owner" switch | The owner portal of one demo client. |
| Cleaner on another device | `http://127.0.0.1:22386/agenda` | The printed access code: single use, 72 hours. |
| Operator | The printed e-mail and password | The seeded manager account, for the person running the demo. |

Reset to a fresh company with today's dates, while it runs:

```bash
npm run demo:reset
```

A reset signs everyone out of the demo company and removes every visitor account. Stop with
Ctrl+C. Stopping also discards everything.

A reset rewrites about 1,450 documents, and the Functions then work through their triggers for a
few minutes. Until they finish, the phone can be slow to sign in and its notifications can lag.

## The cleaner's phone

Only for the demo company, a phone is drawn beside the manager screen. It is the real cleaner
app, in a frame, signed in as the demo cleaner. A switch shows the property owner's portal.
Below 1400 px wide (where the manager screen would get too narrow) the phone becomes a "See the cleaner's phone" button that opens it full screen.

- **Separate sign-ins.** The manager page uses the default Firebase app; the phone uses its own
  named app (`demo-cleaner-phone`) with session-only storage. A real cleaner session in the
  same browser (`cleanflow-cleaner-hub`) is a third, untouched one. The frame's name selects the
  phone mode and survives the trip to the checklist and back.
- **Its session.** The phone asks the manager page; the page calls `startDemoCleanerSession`,
  which works only for an active manager of the configured demo company, and only for the
  cleaner the seed named (`demoPhoneCleanerId`). Sessions are added, never replaced, so
  visitors do not sign each other out. Messages between the page and the phone check both the
  sending window and the origin.
- **Notifications.** A real push cannot reach a drawn phone. When the manager offers or
  assigns a service, the phone's live agenda changes and the page shows a notification on the
  phone, labelled "Simulated notification". The first agenda is the baseline.
- **Photos.** A drawn phone has no camera: the checklist offers "Use a sample photo", a drawn
  picture that goes through the same upload. The button exists only inside the demo phone.
- **Owner link.** Each switch to the owner view issues a new portal link for that client, which
  turns off the previous one. Another visitor's owner view then needs a new switch.

### The phone, step by step

1. Open an unassigned service, offer it to the demo cleaner, then "Create public link": the
   offer reaches the cleaner's app only with a link, as in the real product. The phone shows a
   simulated notification.
2. On the phone, Offers → the service → "I'm interested". On the manager screen, "Refresh offers"
   shows her answer (the offers list does not update by itself), then confirm her: a second
   simulated notification.
3. On the phone, Agenda → the service → open the checklist, answer it, "Use a sample photo",
   then send it for review and confirm. The manager's service shows "Ready for manager review".
4. Switch to "Property owner" to see the client's portal.

## A five-minute walkthrough

1. **Home (manager).** Today's services, who is on each, and what needs attention.
2. **Services.** Open an unassigned service: offer it to cleaners, or assign one directly.
3. **Cleaners.** Under a cleaner, generate a Hub access code (single use, 72 hours). Open
   `/agenda` in a phone-sized window and enter it: the cleaner sees only her own schedule.
4. **Weekly close.** Past weeks are paid; the last days are still open.
5. **Clients.** Issue a client's portal link and open it: the owner sees only his properties.

## What does not work in the demo

- **Push notifications.** They need a real project and a registered phone. A phone already
  registered with another company cannot register for a demo cleaner.
- **Scheduled reminders** (`onSchedule`) do not fire by themselves on the emulators. In a real
  project they would also run for the demo company.
- **Notification health reporting** is limited to the original company.
- **Feedback** from the demo company is stored in the demo company and never reaches GitHub.
- **Phones and installation.** The local app points at `127.0.0.1`, so it opens only on this
  computer. Use a phone-sized browser window or the iOS Simulator.
- **WhatsApp and e-mail** buttons open a prepared message to a fictional `555` number. Do not send it.

## A shared public demo

The same seed can write the demo company into a real project, as a second organization next
to the existing one. It is refused unless both are set, which happens only after the owner's
explicit go-ahead:

- `CLEANFLOW_DEMO_SEED_PROJECT=<project id>`, matching `--project`;
- `CLEANFLOW_DEMO_MANAGER_PASSWORD` (12 or more characters).

The hosted build then needs `VITE_DEMO_ORGANIZATION_ID`, and the Functions need
`DEMO_ORGANIZATION_ID`, both naming the demo company. Without them, `/demo` shows the normal
sign-in and both demo Functions refuse every call. They also refuse any company that is the
default one or whose document lacks `demo: true`.

Hosting today sends `X-Frame-Options: DENY` on every page, which blocks the phone frame. A hosted
phone needs `SAMEORIGIN` instead (frames from the same site only; other sites stay blocked).
`firebase.demo.json` already uses it; `firebase.json` is unchanged and needs the owner's go-ahead.

Before that, these are still open:

- A seed writes about 1,450 documents and runs the schedule triggers for each service.
- Visitors share the project's free quota with the existing company. `startDemoVisit` allows
  120 new visits an hour; there is no limit on what a visit does after that.
- Any visitor can change the demo company until the next reset.
- Visitor accounts pile up until the next reset, which removes them.
- A visitor can change the password or e-mail of, or delete, only her own throwaway account.
  The seeded operator account's password is never shown on the page or built into the app.

## Isolation

- `scripts/demo/seedDemoCompany.test.mjs`: under the real Rules, each company's manager lists,
  reads and writes only her own company, and the seed never changes the existing company.
- `security/tenantIsolation.test.mjs` and `security/tenantIsolationFunctions.test.mjs`: every
  Firestore path and every exported Function, called across companies.
