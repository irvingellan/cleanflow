import { describe, expect, it } from "vitest";
import { Timestamp } from "firebase-admin/firestore";
import { recordWorkActivity, workActivityReference, workActivityRefreshMilliseconds, workActivitySources } from "./workActivity.js";

const now = new Date("2026-12-03T17:00:00Z");
const ids = { organizationId: "org-a", jobId: "job-a", cleanerId: "cleaner-a" };
const database = { doc: path => ({ path }) };
const reference = workActivityReference(database, ids.organizationId, ids.jobId, ids.cleanerId);

function record(current, source) {
  const writes = [];
  const transaction = {
    create: (ref, data) => writes.push({ type: "create", path: ref.path, data }),
    update: (ref, data) => writes.push({ type: "update", path: ref.path, data }),
  };
  const snapshot = current === undefined ? { exists: false, data: () => undefined } : { exists: true, data: () => current };
  recordWorkActivity(transaction, reference, snapshot, { ...ids, now, source });
  return writes;
}

const minutesAgo = minutes => Timestamp.fromMillis(now.getTime() - minutes * 60_000);

describe("background work activity", () => {
  it("lives under the service, one document per cleaner, and refuses unsafe IDs", () => {
    expect(reference.path).toBe("organizations/org-a/jobs/job-a/workActivity/cleaner-a");
    for (const unsafe of ["", "a/b", ".", "..", "__name__", null, "x".repeat(257)]) {
      expect(workActivityReference(database, "org-a", "job-a", unsafe)).toBeNull();
    }
    expect(record(undefined, workActivitySources.answer).length).toBe(1);
  });

  it("creates the record on the first answer, with server time and the source", () => {
    const [write] = record(undefined, workActivitySources.answer);
    expect(write).toMatchObject({ type: "create", data: { ...ids, firstActionSource: "CHECKLIST_ANSWER" } });
    expect(write.data).toHaveProperty("firstActionAt");
    expect(write.data).toHaveProperty("lastActionAt");
    expect(write.data).not.toHaveProperty("checklistSentAt");
    expect(write.data).not.toHaveProperty("firstPhotoAt");
  });

  it("keeps the first saved photo as its own start time, once", () => {
    const [created] = record(undefined, workActivitySources.photo);
    expect(created.data).toMatchObject({ firstActionSource: "CHECKLIST_PHOTO" });
    expect(created.data).toHaveProperty("firstPhotoAt");
    // A photo after an answer adds the photo time even while the last action is fresh.
    const [added] = record({ firstActionAt: minutesAgo(3), lastActionAt: minutesAgo(1) }, workActivitySources.photo);
    expect(added).toMatchObject({ type: "update" });
    expect(Object.keys(added.data)).toEqual(["firstPhotoAt"]);
    expect(record({ lastActionAt: minutesAgo(1), firstPhotoAt: minutesAgo(2) }, workActivitySources.photo)).toEqual([]);
    const [later] = record({ lastActionAt: minutesAgo(9), firstPhotoAt: minutesAgo(40) }, workActivitySources.photo);
    expect(Object.keys(later.data)).toEqual(["lastActionAt"]);
  });

  it("moves the last action at most every 5 minutes, so each tap does not write", () => {
    expect(record({ lastActionAt: minutesAgo(1) }, workActivitySources.answer)).toEqual([]);
    expect(record({ lastActionAt: minutesAgo(4.9), firstPhotoAt: minutesAgo(9) }, workActivitySources.photo)).toEqual([]);
    expect(workActivityRefreshMilliseconds).toBe(5 * 60_000);
    expect(record({ lastActionAt: minutesAgo(5), firstPhotoAt: minutesAgo(9) }, workActivitySources.photo)).toMatchObject([{ type: "update" }]);
    expect(Object.keys(record({ lastActionAt: minutesAgo(30) }, workActivitySources.answer)[0].data)).toEqual(["lastActionAt"]);
  });

  it("always records the send, keeps the first send time and never rewrites the first action", () => {
    const [first] = record({ firstActionAt: minutesAgo(90), lastActionAt: minutesAgo(1) }, workActivitySources.sent);
    expect(Object.keys(first.data).sort()).toEqual(["checklistSentAt", "lastActionAt"]);
    const [again] = record({ firstActionAt: minutesAgo(90), lastActionAt: minutesAgo(1), checklistSentAt: minutesAgo(1) }, workActivitySources.sent);
    expect(Object.keys(again.data)).toEqual(["lastActionAt"]);
  });

  it("does nothing without a safe reference", () => {
    const writes = [];
    recordWorkActivity({ create: () => writes.push(1), update: () => writes.push(1) }, null, null, { ...ids, now, source: workActivitySources.answer });
    expect(writes).toEqual([]);
  });
});
