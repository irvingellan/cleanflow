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
Rules and Functions, writes the demo company and prints three logins:

| Role | Where | How |
| --- | --- | --- |
| Manager | `http://127.0.0.1:22386/demo` | The page shows the test login. "Use demo login" fills it in. |
| Cleaner | `http://127.0.0.1:22386/agenda` | Enter the printed access code. It is single use and lasts 72 hours. |
| Property owner | The printed `/portal?t=…` link | Opens the client portal for one client. |

Reset to a fresh company with today's dates, while it runs:

```bash
npm run demo:reset
```

A reset signs everyone out of the demo company. Stop with Ctrl+C. Stopping also discards everything.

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

The hosted build then needs `VITE_DEMO_LOGIN_EMAIL`, `VITE_DEMO_LOGIN_PASSWORD` and
`VITE_DEMO_ORGANIZATION_ID`. Without all three, `/demo` shows the normal sign-in.

Before that, these are still open:

- A seed writes about 1,450 documents and runs the schedule triggers for each service.
- Visitors share the project's free quota with the existing company. There are no visitor limits yet.
- Anyone with the login can change the demo company until the next reset.
- Anyone with the login can also change the shared account's password or e-mail, or delete it,
  from the browser. A reset restores the password but not a changed e-mail or a deleted account.
- A visitor has no fixed cleaner login: a Hub access code works once.

## Isolation

- `scripts/demo/seedDemoCompany.test.mjs`: under the real Rules, each company's manager lists,
  reads and writes only her own company, and the seed never changes the existing company.
- `security/tenantIsolation.test.mjs` and `security/tenantIsolationFunctions.test.mjs`: every
  Firestore path and every exported Function, called across companies.
