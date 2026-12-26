import { expect, it, vi } from "vitest";
import { recordCleanerJobInboxEvents } from "./cleanerNotificationEvents.js";

it("tells the cleaner when a service was deleted from the database, not archived", async () => {
  const create = vi.fn();
  const inbox = { doc: (id) => ({ id }) };
  const database = {
    collection: () => ({ doc: () => ({ collection: () => ({ doc: () => ({ collection: () => inbox }) }) }) }),
    runTransaction: (work) => work({ getAll: async (...references) => references.map(() => ({ exists: false })), create }),
  };
  // Firestore builds an event's "before" record without a read time, and refuses to answer when asked for it.
  const before = {
    data: () => ({ operationalStatus: "ASSIGNED", assignedCleanerId: "cleaner-1", scheduledDate: "2026-10-01" }),
    get readTime() { throw new Error("Called 'readTime' on a local document"); },
  };
  const after = { data: () => undefined, updateTime: undefined };

  await expect(recordCleanerJobInboxEvents(database, {
    organizationId: "example-studio", jobId: "job-1", before, after, eventId: "event-1",
  })).resolves.toBe(1);
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({
    type: "CANCELLED", cleanerId: "cleaner-1", createdAt: expect.anything(),
  }));
});
