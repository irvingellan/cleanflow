import { getAuth } from "firebase/auth";
import { deleteField, doc, getDoc, runTransaction, serverTimestamp, setDoc, updateDoc } from "firebase/firestore/lite";
import { firebaseApp } from "../../services/firebase/client.js";
import { managerOrganizationId as organizationId } from "../../services/firebase/config.js";
import { serverFirestore, withReadDeadline } from "../../services/firebase/serverReads.js";
import { validFeeCents } from "./billingStatementModel.js";

// What the manager keeps for the invoices: the company's logo, name and how to pay, the day each
// client pays, and the extra charge of one job. Each write answers or fails, so a phone without
// signal never stays on "Saving…".

const deviceCompanyKey = `cleanflow-statement-company:${organizationId}`;
const text = (value) => (typeof value === "string" ? value.trim() : "");
const record = (...path) => doc(serverFirestore(), "organizations", organizationId, ...path);
const settingsRecord = () => record("settings", "statement");
const managerUid = () => getAuth(firebaseApp).currentUser?.uid;

function storedLogo(logo) {
  const isSize = (value) => Number.isInteger(value) && value > 0;
  return typeof logo?.data === "string" && logo.data.startsWith("data:image/jpeg;base64,") && isSize(logo.width) && isSize(logo.height)
    ? { data: logo.data, width: logo.width, height: logo.height } : null;
}

/** The name was once kept only on the device where it was typed. */
function deviceCompany() {
  try { return text(window.localStorage.getItem(deviceCompanyKey)); }
  catch { return ""; }
}

/** What goes on every invoice: `{ companyName, howToPay, logo }`, the logo as `{ data, width, height }` or null. */
export async function getStatementSettings() {
  const snapshot = await withReadDeadline(getDoc(settingsRecord()));
  if (!snapshot.exists()) return { companyName: deviceCompany(), howToPay: "", logo: null };
  const { companyName, howToPay, logo } = snapshot.data();
  return { companyName: text(companyName), howToPay: text(howToPay), logo: storedLogo(logo) };
}

export async function saveStatementSettings({ companyName, howToPay, logo }) {
  const settings = { companyName: text(companyName), howToPay: text(howToPay), logo: storedLogo(logo) };
  await withReadDeadline(setDoc(settingsRecord(), { ...settings, updatedAt: serverTimestamp(), updatedByUid: managerUid() }));
  return settings;
}

/** The day of the week this client pays: 0 is Sunday, null is no fixed day. */
export async function saveClientPaymentWeekday(clientId, weekday) {
  await withReadDeadline(updateDoc(record("clients", clientId), {
    paymentWeekday: weekday ?? deleteField(), updatedAt: serverTimestamp(),
  }));
}

async function changeFees(jobId, change) {
  const job = record("jobs", jobId);
  await withReadDeadline(runTransaction(serverFirestore(), async (transaction) => {
    const snapshot = await transaction.get(job);
    if (!snapshot.exists()) throw Object.assign(new Error("Job not found."), { code: "not-found" });
    const stored = snapshot.data().billing?.additionalFees;
    const fees = Array.isArray(stored) ? stored : [];
    const next = change(fees);
    if (next !== fees) transaction.update(job, { "billing.additionalFees": next, updatedAt: serverTimestamp() });
  }));
}

/** `id` is made once per form, so pressing the button again never charges twice: the last amount typed stays. */
export async function addAdditionalFee(jobId, { id, amountCents, reason }) {
  if (!id || !validFeeCents(amountCents)) throw new RangeError("An additional fee needs an amount above zero.");
  const fee = { id, amountCents, reason: text(reason), addedAt: new Date().toISOString(), addedByUid: managerUid() };
  await changeFees(jobId, (fees) => [...fees.filter((other) => other?.id !== id), fee]);
}

export async function removeAdditionalFee(jobId, feeId) {
  await changeFees(jobId, (fees) => (fees.some((fee) => fee?.id === feeId) ? fees.filter((fee) => fee?.id !== feeId) : fees));
}
