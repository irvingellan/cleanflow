// Fictitious houses, cleaners and services for the repetition. "Today" in these checks is December 26, 2026.
export const repeatHouse = { id: "house-jasmim", name: "Casa Jasmim (exemplo)", address: "Rua Exemplo, 10", clientId: "client-1", clientName: "Cliente Exemplo",
  defaultClientPrice: 180, defaultCleanerPrice: 90, active: true };
export const repeatCleaners = [
  { id: "cleaner-ana", name: "Ana Souza (exemplo)", active: true }, { id: "cleaner-bia", name: "Bia Lima (exemplo)", active: true },
];

/** Ana is away in the week of January 11. */
export const repeatDaysOff = [{ cleanerId: "cleaner-ana", startDate: "2027-01-11", endDate: "2027-01-15" }];

const rule = { seriesId: "week-1", frequency: "WEEKLY", weekdays: [2] };
const service = (id, scheduledDate, extra = {}) => ({
  id, scheduledDate, scheduledStart: "11:00", propertyId: repeatHouse.id, propertyName: repeatHouse.name, clientId: "client-1", clientName: "Cliente Exemplo",
  clientPrice: 180, cleanerPayout: 90, notes: "", serviceType: "STANDARD", schemaVersion: 2, operationalStatus: "UNASSIGNED", assignedCleanerIds: [], ...extra,
});

/** One weekly repetition with a cleaner on the first service, and one service of its own on another day. */
export function repeatSchedule() {
  const taken = { operationalStatus: "ASSIGNED", assignedCleanerIds: ["cleaner-ana"], assignedCleanerNames: ["Ana Souza (exemplo)"] };
  return [
    service("week-1", "2026-12-29", { ...taken, repeat: { ...rule } }),
    service("week-2", "2027-01-05", { repeat: { ...rule } }),
    service("week-3", "2027-01-12", { repeat: { ...rule } }),
    service("week-4", "2027-01-19", { repeat: { ...rule, endsOn: "2027-01-19" } }),
    service("single", "2027-02-02", { serviceType: "DEEP" }),
  ];
}
