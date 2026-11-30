export async function getJobs({ date }) {
  const service = {
    id: "synthetic-other", schemaVersion: 2, propertyId: "synthetic-house", scheduledDate: date,
    scheduledStart: "08:30", operationalStatus: "ASSIGNED", assignedCleanerIds: ["experienced"],
  };
  return { jobs: [service, { ...service, id: "synthetic-elsewhere", propertyId: "synthetic-other-house" }], hasMore: false };
}

// The same UI as the app, with a test-only, read-only service projection.
export async function getCleanerSelectionContext() {
  return {
    byCleanerId: {
      experienced: {
        sameDayServices: [
          { start: "08:30", propertyName: "Casa fictícia de demonstração", atThisHouse: true },
          { start: "15:00", propertyName: "Outra casa fictícia", atThisHouse: false },
        ],
        completedHereCount: 3,
        lastCompletedHereDate: "2026-11-05",
      },
      returning: {
        sameDayServices: [],
        completedHereCount: 1,
        lastCompletedHereDate: "2026-10-22",
      },
      scheduled: {
        sameDayServices: [{ start: null, propertyName: null, atThisHouse: false }],
        completedHereCount: 0,
        lastCompletedHereDate: null,
      },
    },
    historyPartial: false,
    schedulePartial: false,
    historyLimit: 40,
  };
}
