import { useEffect, useState } from "react";
import { rosterCleanerIds } from "../jobs/offerSlots.js";
import { getCleanerNamesById } from "./cleanerService.js";

const nobody = Object.freeze({});

/** The names of the cleaners in these services: `null` while they are on the way, empty when they cannot be read. */
export function useCleanerNames(jobs) {
  const wanted = JSON.stringify([...new Set(jobs.flatMap(rosterCleanerIds))].sort());
  const [names, setNames] = useState({ wanted: null, byId: null });

  useEffect(() => {
    const cleanerIds = JSON.parse(wanted);
    if (!cleanerIds.length) return undefined;
    let isCurrent = true;
    const settle = (byId) => { if (isCurrent) setNames({ wanted, byId }); };
    getCleanerNamesById(cleanerIds).then(settle, () => settle(nobody));
    return () => { isCurrent = false; };
  }, [wanted]);

  if (wanted === "[]") return nobody;
  return names.wanted === wanted ? names.byId : null;
}
