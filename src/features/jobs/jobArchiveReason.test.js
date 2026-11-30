import { describe, expect, it } from "vitest";
import { buildJobArchiveReason, isValidJobArchiveReason, jobArchiveNotifiesCleaner, jobArchiveSummary } from "./jobArchiveReason.js";
import { messages } from "../../i18n/messages/index.js";

const en = (key, values = {}) => messages.en[key].replace("{date}", values.date);
const archivedAt = { toDate: () => new Date(2026, 10, 29, 12) };

describe("service delete reason", () => {
  it("requires a known reason and a text only for Other", () => {
    expect(isValidJobArchiveReason()).toBe(false);
    expect(isValidJobArchiveReason({ reason: "SOMETHING_ELSE", note: "x" })).toBe(false);
    expect(isValidJobArchiveReason({ reason: "OTHER", note: "   " })).toBe(false);
    expect(isValidJobArchiveReason({ reason: "CLIENT_CANCELLED", note: "x".repeat(201) })).toBe(false);
    expect(buildJobArchiveReason({ reason: "CLIENT_CANCELLED", note: " " }))
      .toEqual({ archiveReason: "CLIENT_CANCELLED", archiveNote: null });
    expect(buildJobArchiveReason({ reason: "OTHER", note: " Test text " }))
      .toEqual({ archiveReason: "OTHER", archiveNote: "Test text" });
    expect(() => buildJobArchiveReason()).toThrow("valid reason");
  });

  it("says the cleaner is notified only when a live service has a cleaner", () => {
    const assigned = { schemaVersion: 2, operationalStatus: "ASSIGNED", assignedCleanerIds: ["cleaner-a"] };
    expect(jobArchiveNotifiesCleaner(assigned)).toBe(true);
    expect(jobArchiveNotifiesCleaner({ operationalStatus: "IN_PROGRESS", assignedCleanerId: "cleaner-a" })).toBe(true);
    expect(jobArchiveNotifiesCleaner({ ...assigned, assignedCleanerIds: [] })).toBe(false);
    expect(jobArchiveNotifiesCleaner({ ...assigned, operationalStatus: "COMPLETED" })).toBe(false);
  });

  it("describes the date, the current user and the reason, also for old records", () => {
    const options = { translate: en, language: "en", currentUid: "manager-a" };
    expect(jobArchiveSummary({ archivedAt, archivedBy: "manager-a", archiveReason: "OTHER", archiveNote: "Test text" }, options))
      .toBe("Deleted on Nov 29, 2026 by you — Other: Test text");
    expect(jobArchiveSummary({ archivedAt, archivedBy: "manager-b" }, options))
      .toBe("Deleted on Nov 29, 2026 — Reason not recorded");
    expect(jobArchiveSummary({ archivedAt: true, archivedBy: "manager-a", archiveReason: "CLIENT_CANCELLED" }, options))
      .toBe("Deleted by you — The client cancelled");
  });
});
