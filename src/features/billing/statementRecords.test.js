import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addAdditionalFee, getStatementSettings, removeAdditionalFee, saveClientPaymentWeekday, saveStatementSettings,
} from "./statementRecords.js";

const store = vi.hoisted(() => ({ records: new Map(), writes: [], uid: "manager-a" }));
const snapshot = (path) => ({ exists: () => store.records.has(path), data: () => structuredClone(store.records.get(path)) });

vi.mock("firebase/firestore/lite", () => ({
  deleteField: () => "delete-field",
  doc: (_database, ...path) => path.join("/"),
  getDoc: async (path) => snapshot(path),
  runTransaction: async (_database, work) => work({
    get: async (path) => snapshot(path),
    update: (path, change) => store.writes.push([path, change]),
  }),
  serverTimestamp: () => "server-time",
  setDoc: async (path, record) => { store.writes.push([path, record]); },
  updateDoc: async (path, change) => { store.writes.push([path, change]); },
}));
vi.mock("firebase/auth", () => ({ getAuth: () => ({ currentUser: store.uid ? { uid: store.uid } : null }) }));
vi.mock("../../services/firebase/client.js", () => ({ firebaseApp: {} }));
vi.mock("../../services/firebase/serverReads.js", () => ({ serverFirestore: () => ({}), withReadDeadline: (promise) => promise }));

const settingsPath = "organizations/cleanflow-demo/settings/statement";
const jobPath = "organizations/cleanflow-demo/jobs/job-1";
const logo = { data: "data:image/jpeg;base64,/9j/AA==", width: 640, height: 273 };

beforeEach(() => {
  store.records.clear();
  store.writes.length = 0;
  store.uid = "manager-a";
  window.localStorage.clear();
});

describe("what every invoice carries", () => {
  it("is empty until the manager saves it", async () => {
    await expect(getStatementSettings()).resolves.toEqual({ companyName: "", howToPay: "", logo: null });
  });

  it("starts with the name typed on this device before it was kept with the company", async () => {
    window.localStorage.setItem("cleanflow-statement-company:cleanflow-demo", " Example Cleaning ");
    await expect(getStatementSettings()).resolves.toEqual({ companyName: "Example Cleaning", howToPay: "", logo: null });
    store.records.set(settingsPath, { companyName: "", howToPay: "Zelle", logo: null });
    await expect(getStatementSettings()).resolves.toEqual({ companyName: "", howToPay: "Zelle", logo: null });
  });

  it("reads back only what the invoice uses, and no logo that could not be drawn", async () => {
    store.records.set(settingsPath, { companyName: "Example Cleaning", howToPay: "Zelle", logo: { ...logo, other: true }, updatedByUid: "manager-b" });
    await expect(getStatementSettings()).resolves.toEqual({ companyName: "Example Cleaning", howToPay: "Zelle", logo });
    for (const broken of [{ ...logo, data: "https://example.com/logo.png" }, { ...logo, width: 0 }, { ...logo, height: "273" }, "logo"]) {
      store.records.set(settingsPath, { companyName: "", howToPay: "", logo: broken });
      expect((await getStatementSettings()).logo).toBeNull();
    }
  });

  it("saves the whole record with who changed it, and gives back what was saved", async () => {
    await expect(saveStatementSettings({ companyName: " Example Cleaning ", howToPay: " Zelle: 555 0100\n", logo }))
      .resolves.toEqual({ companyName: "Example Cleaning", howToPay: "Zelle: 555 0100", logo });
    expect(store.writes).toEqual([[settingsPath, {
      companyName: "Example Cleaning", howToPay: "Zelle: 555 0100", logo, updatedAt: "server-time", updatedByUid: "manager-a",
    }]]);
  });
});

it("keeps the day of the week a client pays, or clears it", async () => {
  await saveClientPaymentWeekday("client-a", 2);
  await saveClientPaymentWeekday("client-a", null);
  expect(store.writes).toEqual([
    ["organizations/cleanflow-demo/clients/client-a", { paymentWeekday: 2, updatedAt: "server-time" }],
    ["organizations/cleanflow-demo/clients/client-a", { paymentWeekday: "delete-field", updatedAt: "server-time" }],
  ]);
});

describe("additional cleaning fee", () => {
  const fees = () => store.writes[0][1]["billing.additionalFees"];

  it("adds the charge to the job beside the ones it has, with who added it", async () => {
    store.records.set(jobPath, { clientPrice: 200, billing: { additionalFees: [{ id: "old", amountCents: 1000, reason: "" }] } });
    await addAdditionalFee("job-1", { id: "new", amountCents: 4000, reason: " Extra dirty " });
    expect(store.writes).toEqual([[jobPath, expect.objectContaining({ updatedAt: "server-time" })]]);
    expect(fees()).toEqual([
      { id: "old", amountCents: 1000, reason: "" },
      { id: "new", amountCents: 4000, reason: "Extra dirty", addedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/), addedByUid: "manager-a" },
    ]);
  });

  it("counts once when the button is pressed again after a lost answer, with the amount typed last", async () => {
    store.records.set(jobPath, { billing: { additionalFees: [{ id: "new", amountCents: 2000, reason: "" }, { id: "old", amountCents: 1000, reason: "" }] } });
    await addAdditionalFee("job-1", { id: "new", amountCents: 3000, reason: "Oven" });
    expect(fees()).toEqual([{ id: "old", amountCents: 1000, reason: "" }, expect.objectContaining({ id: "new", amountCents: 3000, reason: "Oven" })]);
  });

  it("removes only the chosen one", async () => {
    store.records.set(jobPath, { billing: { additionalFees: [{ id: "one", amountCents: 1000 }, { id: "two", amountCents: 2000 }] } });
    await removeAdditionalFee("job-1", "one");
    expect(fees()).toEqual([{ id: "two", amountCents: 2000 }]);
  });

  it("refuses an amount no client should see, and a job that is gone", async () => {
    store.records.set(jobPath, {});
    for (const amountCents of [0, -100, 12.5, null, 10_000_001]) {
      await expect(addAdditionalFee("job-1", { id: "new", amountCents, reason: "" })).rejects.toThrow(RangeError);
    }
    await expect(addAdditionalFee("other", { id: "new", amountCents: 100, reason: "" })).rejects.toMatchObject({ code: "not-found" });
    expect(store.writes).toEqual([]);
  });
});
