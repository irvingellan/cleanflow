export function createJobListFilters(overrides = {}) {
  return {
    // Open work is the default; completed services stay one tap away.
    status: "open",
    datePreset: "any",
    date: "",
    cleanerId: "",
    propertyId: "",
    clientId: "",
    clientName: "",
    search: "",
    withPhotos: false,
    ...overrides,
  };
}

export function dashboardJobListFilters(filter) {
  if (filter === "today") return createJobListFilters({ status: "all", datePreset: "today" });
  if (filter === "needs-assignment") {
    return createJobListFilters({ status: "needs-assignment" });
  }
  if (filter === "in-progress") {
    return createJobListFilters({ status: "in-progress" });
  }
  if (filter === "completed-today") {
    return createJobListFilters({ status: "completed", datePreset: "today" });
  }

  return createJobListFilters();
}

/** A date, a period or "With photos" narrows the list enough to include finished work. */
export function jobFiltersAreNarrowed(filters) {
  return Boolean(filters.date) || filters.datePreset !== "any" || Boolean(filters.withPhotos);
}

/**
 * Applies a filter change. Open work is the default, but a narrowed list shows
 * everything in it, finished or not: "open" widens to "all" and returns when
 * the narrowing is cleared. A status chosen in the same change is kept.
 */
export function applyJobFilterUpdates(filters, updates) {
  const next = { ...filters, ...updates };
  if ("status" in updates) return next;
  const narrowed = jobFiltersAreNarrowed(next);
  if (narrowed && next.status === "open") next.status = "all";
  if (!narrowed && jobFiltersAreNarrowed(filters) && next.status === "all") next.status = "open";
  return next;
}
