import { describe, expect, it } from "vitest";
import { lastServiceLabel, servicesByRecord } from "./recordServices.js";

const today = "2026-12-04";
const job = (id, scheduledDate, operationalStatus, more = {}) => ({ id, scheduledDate, operationalStatus, propertyId: "house", ...more });

describe("servicesByRecord", () => {
  it("keeps the earliest open service and the latest completed one of each record", () => {
    const services = servicesByRecord([
      job("later", "2026-12-08", "ASSIGNED"),
      job("next", "2026-12-05", "UNASSIGNED", { scheduledStart: "09:00" }),
      job("same-day-later", "2026-12-05", "ASSIGNED", { scheduledStart: "13:00" }),
      job("older", "2026-11-10", "COMPLETED"),
      job("last", "2026-11-24", "COMPLETED"),
      job("elsewhere", "2026-12-04", "IN_PROGRESS", { propertyId: "other" }),
    ], today, ({ propertyId }) => [propertyId]);

    expect(services.get("house")).toMatchObject({ next: { id: "next" }, last: { id: "last" } });
    expect(services.get("other")).toMatchObject({ next: { id: "elsewhere" }, last: null });
  });

  it("never takes a deleted, overdue or finished service for the next one", () => {
    const services = servicesByRecord([
      job("deleted", "2026-12-05", "ASSIGNED", { archivedAt: { seconds: 1 } }),
      job("overdue", "2026-12-01", "ASSIGNED"),
      job("done-today", today, "COMPLETED"),
    ], today, ({ propertyId }) => [propertyId]);

    expect(services.get("house")).toMatchObject({ next: null, last: { id: "done-today" } });
  });

  it("counts one service once for each record it belongs to, and skips a missing link", () => {
    const services = servicesByRecord([job("a", "2026-12-06", "ASSIGNED", { clientId: "client" }), job("b", "2026-12-05", "ASSIGNED")],
      today, ({ clientId }) => [clientId, clientId, null]);

    expect([...services.keys()]).toEqual(["client"]);
    expect(services.get("client").next.id).toBe("a");
  });
});

describe("lastServiceLabel", () => {
  it("names the day of the last service in each language", () => {
    expect(lastServiceLabel({ scheduledDate: "2026-11-24" }, today, "en")).toBe("Last: Nov 24");
    expect(lastServiceLabel({ scheduledDate: "2026-11-24" }, today, "pt")).toBe("Último: 24 de nov.");
    expect(lastServiceLabel({ scheduledDate: today }, today, "es")).toBe("Último: Hoy");
    expect(lastServiceLabel({ scheduledDate: "2025-11-24" }, today, "en")).toBe("Last: Nov 24, 2025");
  });

  it("says when nothing was found in the period that was read", () => {
    expect(lastServiceLabel(null, today, "pt")).toBe("Nenhum serviço nos últimos 2 meses");
    expect(lastServiceLabel(null, today, "en")).toBe("No jobs in the last 2 months");
  });
});
