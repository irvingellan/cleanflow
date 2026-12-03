// The local demonstration: the real app, Rules and Functions on the emulators,
// with the fictional demo company as a second organization.
//
//   npm run demo          build, start, seed, print the three logins; Ctrl+C stops it
//   npm run demo:reset    while it runs: rewrite the demo company with today's dates
//
// Nothing here can reach a real project: the emulators run the disposable
// demo-cleanflow project and Google credentials point at a path that does not exist.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const project = "demo-cleanflow";
const config = JSON.parse(readFileSync(new URL("../../firebase.demo.json", import.meta.url), "utf8"));
const port = (name) => config.emulators[name].port;
const origin = `http://127.0.0.1:${port("hosting")}`;
const emulatorEnv = {
  FIRESTORE_EMULATOR_HOST: `127.0.0.1:${port("firestore")}`,
  FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${port("auth")}`,
  GCLOUD_PROJECT: project,
  GOOGLE_CLOUD_PROJECT: project,
};
const denied = "/nonexistent/cleanflow-demo-no-credentials.json";
const secretFile = new URL("../../functions/.secret.local", import.meta.url);
const secrets = "DEV_CENTER_DEVELOPER_UIDS=demo-nonmember\nGITHUB_FEEDBACK_TOKEN=demo-disabled\n";
// The emulator asks for the Functions parameters; answering with their defaults keeps it non-interactive.
const paramsFile = new URL("../../functions/.env.local", import.meta.url);
// DEMO_ORGANIZATION_ID turns on the demo Functions (visitor accounts and the demo phone) for this company only.
const params = "DEV_CENTER_SANDBOX_PROJECT_ID=\nMANAGER_REMINDER_PROVIDER=fcm\nDEMO_ORGANIZATION_ID=sample-cleaning-demo\n";

// The seeded manager's local emulator password, for the operator only: visitors enter
// through "Enter the demo" on /demo, each with a throwaway account.
export const localDemoPassword = "sample-cleaning-demo";
const password = () => process.env.CLEANFLOW_DEMO_MANAGER_PASSWORD || localDemoPassword;

function run(command, args, env) {
  const result = spawnSync(command, args, { stdio: "inherit", env: { ...process.env, ...env } });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} stopped (${result.signal || `exit ${result.status}`}).`);
}

/** Builds the app against the demo ports, with the demo entry on /demo. */
async function build() {
  const { demoOrganizationId } = await import("./demoCompanyData.mjs");
  run("./node_modules/.bin/vite", ["build", "--mode", "emulator", "--outDir", "dist-demo", "--emptyOutDir"], {
    VITE_CLEANFLOW_EMULATOR_AUTH_PORT: String(port("auth")),
    VITE_CLEANFLOW_EMULATOR_FIRESTORE_PORT: String(port("firestore")),
    VITE_CLEANFLOW_EMULATOR_FUNCTIONS_PORT: String(port("functions")),
    VITE_CLEANFLOW_EMULATOR_STORAGE_PORT: String(port("storage")),
    VITE_DEMO_ORGANIZATION_ID: demoOrganizationId,
  });
}

/** Seeds the demo company, then issues a cleaner code and an owner link through the real Functions. */
export async function seedAndIssueLogins(env = process.env) {
  const [{ initializeApp: initializeAdmin, deleteApp: deleteAdmin }, { getAuth }, { getFirestore }] = await Promise.all([
    import("firebase-admin/app"), import("firebase-admin/auth"), import("firebase-admin/firestore")]);
  const { parseDemoCommand, seedDemoCompany } = await import("./seedDemoCompany.mjs");
  const { demoManagerEmail } = await import("./demoCompanyData.mjs");
  const command = parseDemoCommand(["--project", project, "--apply"], env);
  const admin = initializeAdmin({ projectId: project }, `demo-run-${Date.now()}`);
  let result;
  try {
    result = await seedDemoCompany({ db: getFirestore(admin), auth: getAuth(admin) }, command, { password: password() });
  } finally {
    await deleteAdmin(admin);
  }

  const [{ initializeApp, deleteApp }, { connectAuthEmulator, inMemoryPersistence, initializeAuth, signInWithEmailAndPassword },
    { connectFunctionsEmulator, getFunctions, httpsCallable }] = await Promise.all([
    import("firebase/app"), import("firebase/auth"), import("firebase/functions")]);
  const app = initializeApp({ projectId: project, apiKey: "cleanflow-emulator-api-key" }, `demo-logins-${Date.now()}`);
  try {
    const auth = initializeAuth(app, { persistence: inMemoryPersistence });
    connectAuthEmulator(auth, `http://${env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
    const functions = getFunctions(app, "us-central1");
    connectFunctionsEmulator(functions, "127.0.0.1", port("functions"));
    await signInWithEmailAndPassword(auth, demoManagerEmail, password());
    const cleaner = result.company.cleaners[0];
    const client = result.company.clients[0];
    const { data: code } = await httpsCallable(functions, "issueCleanerAccessCode")({ cleanerId: cleaner.id });
    const { data: portal } = await httpsCallable(functions, "clientPortalAccess")({ clientId: client.id, action: "issue" });
    return {
      written: result.written,
      manager: { url: `${origin}/demo`, email: demoManagerEmail, password: password() },
      cleaner: { url: `${origin}/agenda`, name: cleaner.data.name, code: code.code, expiresAt: code.expiresAt },
      owner: { name: client.data.name, url: `${origin}/portal?${new URLSearchParams({ t: portal.access.token })}` },
    };
  } finally {
    await deleteApp(app);
  }
}

function printLogins(logins) {
  console.log(`
CleanFlow demo is running (sample data only: ${logins.written} documents).

  Visitor   ${logins.manager.url}  ("Enter the demo": a new manager account each visit,
            with the cleaner's phone beside the screen)
  Operator  ${logins.manager.email} / ${logins.manager.password}
  Cleaner   ${logins.cleaner.url}  (${logins.cleaner.name}, on another device)
            access code ${logins.cleaner.code}, single use, until ${logins.cleaner.expiresAt}
  Owner     ${logins.owner.url}  (${logins.owner.name})

Reset to a fresh company: npm run demo:reset. Stop: Ctrl+C.
`);
}

/** Runs inside emulators:exec: seed, print, then hold the emulators open until stopped. */
async function serve() {
  printLogins(await seedAndIssueLogins());
  // Signal listeners alone do not keep Node running; the timer does, until Ctrl+C.
  const keepAlive = setInterval(() => {}, 60_000);
  await new Promise((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  clearInterval(keepAlive);
}

async function start() {
  // Ctrl+C reaches the emulators directly; this process waits for them and then cleans up.
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => {});
  try {
    writeFileSync(secretFile, secrets, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST") throw new Error("Run the demo in a checkout without an existing functions/.secret.local.");
    throw error;
  }
  let ownParams = false;
  try {
    writeFileSync(paramsFile, params, { flag: "wx", mode: 0o600 });
    ownParams = true;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (!readFileSync(paramsFile, "utf8").includes("DEMO_ORGANIZATION_ID=")) {
      console.warn("functions/.env.local exists without DEMO_ORGANIZATION_ID: \"Enter the demo\" and the demo phone stay off.");
    }
  }
  try {
    await build();
    run("./node_modules/.bin/firebase", ["emulators:exec", "--config", "firebase.demo.json", "--project", project,
      "--only", "auth,firestore,functions,storage,hosting", "node scripts/demo/run.mjs serve"], {
      GOOGLE_APPLICATION_CREDENTIALS: denied, GCLOUD_PROJECT: project, GOOGLE_CLOUD_PROJECT: project,
    });
  } finally {
    if (existsSync(secretFile) && readFileSync(secretFile, "utf8") === secrets) unlinkSync(secretFile);
    if (ownParams && existsSync(paramsFile) && readFileSync(paramsFile, "utf8") === params) unlinkSync(paramsFile);
  }
}

async function reset() {
  const response = await fetch(`http://${emulatorEnv.FIREBASE_AUTH_EMULATOR_HOST}/`).catch(() => null);
  if (!response) throw new Error("The demo is not running. Start it with npm run demo.");
  Object.assign(process.env, emulatorEnv, { GOOGLE_APPLICATION_CREDENTIALS: denied });
  printLogins(await seedAndIssueLogins(process.env));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const action = { start, serve, reset }[process.argv[2] || "start"];
  if (!action) {
    console.error("Usage: node scripts/demo/run.mjs [start|reset]");
    process.exit(1);
  }
  action().catch((error) => {
    console.error(error?.message || error);
    process.exitCode = 1;
  });
}
