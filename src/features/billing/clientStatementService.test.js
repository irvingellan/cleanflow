import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getClientContact } from "../clients/clientService.js";
import { getClientPeriodJobs } from "../jobs/jobService.js";
import { getPropertyAddressesById } from "../properties/propertyService.js";
import { resetCurrentOrganizationId, setCurrentOrganizationId } from "../../services/organization/currentOrganization.js";
import { loadClientStatement, readStatementCompany, saveStatementCompany } from "./clientStatementService.js";

vi.mock("../clients/clientService.js", () => ({ getClientContact: vi.fn() }));
vi.mock("../jobs/jobService.js", () => ({ getClientPeriodJobs: vi.fn() }));
vi.mock("../properties/propertyService.js", () => ({ getPropertyAddressesById: vi.fn() }));

const period = { start: "2026-11-09", end: "2026-11-15" };
const job = (overrides = {}) => ({
  id: "job-1", clientId: "client-a", propertyId: "lake", scheduledDate: "2026-11-10",
  operationalStatus: "COMPLETED", dataProvenance: "REAL", clientPrice: 180, ...overrides,
});

beforeEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
  getClientContact.mockResolvedValue({ name: "Client A", phone: "+1 619 555 0100", whatsapp: "", email: "" });
  getClientPeriodJobs.mockResolvedValue([job(), job({ id: "job-2", propertyId: "lake" })]);
  getPropertyAddressesById.mockImplementation(async (ids) => ids.map((id) => ({ id, clientId: "client-a", name: `House ${id}`, address: "100 Example St" })));
});

describe("client statement reads", () => {
  it("reads only this client's jobs in the dates, and each house once", async () => {
    const { draft, phone } = await loadClientStatement({ clientId: "client-a", clientName: "Old name" }, period);
    expect(getClientPeriodJobs).toHaveBeenCalledExactlyOnceWith("client-a", period);
    expect(getPropertyAddressesById).toHaveBeenCalledExactlyOnceWith(["lake"]);
    expect(draft).toMatchObject({ clientName: "Client A", period, totalCents: 36000 });
    expect(draft.lines[0]).toMatchObject({ propertyName: "House lake", address: "100 Example St" });
    expect(phone).toBe("+1 619 555 0100");
  });

  it("prefers the client's WhatsApp number, and keeps the known name when the record has none", async () => {
    getClientContact.mockResolvedValue({ name: "", phone: "+1 619 555 0100", whatsapp: "+55 84 5555 0101", email: "" });
    await expect(loadClientStatement({ clientId: "client-a", clientName: "Old name" }, period))
      .resolves.toMatchObject({ phone: "+55 84 5555 0101", draft: { clientName: "Old name" } });
  });

  it("asks for the houses in groups the database accepts", async () => {
    getClientPeriodJobs.mockResolvedValue(Array.from({ length: 65 }, (_, index) => job({ id: `job-${index}`, propertyId: `house-${index}` })));
    const { draft } = await loadClientStatement({ clientId: "client-a" }, period);
    expect(getPropertyAddressesById.mock.calls.map(([ids]) => ids.length)).toEqual([30, 30, 5]);
    expect(draft.lines).toHaveLength(65);
  });

  it("reads once more when the connection dropped, as Safari does with one it had kept open", async () => {
    getClientPeriodJobs.mockRejectedValueOnce(Object.assign(new Error("The network connection was lost."), { code: "unknown" }));
    await expect(loadClientStatement({ clientId: "client-a" }, period)).resolves.toMatchObject({ draft: { totalCents: 36000 } });
    expect(getClientPeriodJobs).toHaveBeenCalledTimes(2);
  });

  it.each(["permission-denied", "deadline-exceeded"])("does not insist after %s", async (code) => {
    getClientPeriodJobs.mockRejectedValue(Object.assign(new Error(code), { code }));
    await expect(loadClientStatement({ clientId: "client-a" }, period)).rejects.toMatchObject({ code });
    expect(getClientPeriodJobs).toHaveBeenCalledOnce();
  });

  it("fails as a whole when one part does not answer: a statement is never sent with a house missing", async () => {
    getPropertyAddressesById.mockRejectedValue(new Error("unavailable"));
    await expect(loadClientStatement({ clientId: "client-a" }, period)).rejects.toThrow("unavailable");
  });
});

it("remembers the company's name on this device, even when the browser refuses to", () => {
  expect(readStatementCompany()).toBe("");
  saveStatementCompany("Example Cleaning");
  expect(readStatementCompany()).toBe("Example Cleaning");
  const refused = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
  expect(() => saveStatementCompany("Other")).not.toThrow();
  refused.mockRestore();
});

describe("the name at the top with more than one company on this device", () => {
  afterEach(resetCurrentOrganizationId);

  it("never shows one company's name on another company's statement", () => {
    saveStatementCompany("Example Cleaning");
    setCurrentOrganizationId("second-company");
    expect(readStatementCompany()).toBe("");
    saveStatementCompany("Second Cleaning");
    resetCurrentOrganizationId();
    expect(readStatementCompany()).toBe("Example Cleaning");
  });

  it("keeps the name saved before companies were separate", () => {
    window.localStorage.setItem("cleanflow-statement-company:cleanflow-demo", "Example Cleaning");
    expect(readStatementCompany()).toBe("Example Cleaning");
  });
});
