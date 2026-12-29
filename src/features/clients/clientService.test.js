import { beforeEach, describe, expect, it, vi } from "vitest";

const firebase = vi.hoisted(() => ({ deleteField: vi.fn(), doc: vi.fn(), serverTimestamp: vi.fn(), updateDoc: vi.fn() }));
const lite = vi.hoisted(() => ({ getDoc: vi.fn() }));

vi.mock("firebase/firestore", () => ({
  addDoc: vi.fn(),
  collection: vi.fn(),
  deleteField: firebase.deleteField,
  doc: firebase.doc,
  getDocs: vi.fn(),
  query: vi.fn(),
  serverTimestamp: firebase.serverTimestamp,
  updateDoc: firebase.updateDoc,
  where: vi.fn(),
}));
vi.mock("firebase/firestore/lite", () => ({
  collection: vi.fn(), doc: vi.fn(), getDoc: lite.getDoc, getDocs: vi.fn(), query: vi.fn(), where: vi.fn(),
}));
vi.mock("../../services/firebase/serverReads.js", () => ({
  serverFirestore: vi.fn(), withReadDeadline: (read) => read, getServerRecordsById: vi.fn(),
}));
vi.mock("../../services/firebase/client.js", () => ({ db: {} }));

describe("updateClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    firebase.doc.mockReturnValue("client-reference");
    firebase.deleteField.mockReturnValue("delete-field");
    firebase.serverTimestamp.mockReturnValue("updated-time");
  });

  it("preserves Client identity while updating contact fields and clearing blanks", async () => {
    const { updateClient } = await import("./clientService.js");

    await expect(updateClient("client-1", {
      name: "Updated Client",
      email: "client@example.com",
      phone: undefined,
      whatsapp: "+15551234567",
      preferredCommunicationChannel: "WHATSAPP",
      notes: undefined,
    })).resolves.toEqual({
      id: "client-1",
      name: "Updated Client",
      email: "client@example.com",
      phone: undefined,
      whatsapp: "+15551234567",
      preferredCommunicationChannel: "WHATSAPP",
      notes: undefined,
    });
    expect(firebase.updateDoc).toHaveBeenCalledWith("client-reference", {
      name: "Updated Client",
      updatedAt: "updated-time",
      email: "client@example.com",
      phone: "delete-field",
      whatsapp: "+15551234567",
      preferredCommunicationChannel: "WHATSAPP",
      notes: "delete-field",
    });
  });
});

describe("getClientContact", () => {
  const stored = (data) => lite.getDoc.mockResolvedValue({ exists: () => true, data: () => data });

  it("brings the day this client pays, and none when what is stored is not a day of the week", async () => {
    const { getClientContact } = await import("./clientService.js");
    stored({ name: " Example Client ", phone: "+1 619 555 0100", paymentWeekday: 0 });
    await expect(getClientContact("client-1")).resolves.toEqual({
      name: "Example Client", email: "", phone: "+1 619 555 0100", whatsapp: "", paymentWeekday: 0,
    });
    for (const paymentWeekday of [undefined, "2", 7, 1.5]) {
      stored({ name: "Example Client", paymentWeekday });
      expect((await getClientContact("client-1")).paymentWeekday).toBeNull();
    }
  });
});
