import { useEffect, useRef, useState } from "react";

/**
 * Opens a job a list knows only by its ID: reads the full record first. Only the last one
 * asked for opens, and none after the screen is gone.
 */
export function useOpenJobById(load, onOpen) {
  const [openingId, setOpeningId] = useState("");
  const [failedId, setFailedId] = useState("");
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  async function openJob(id) {
    request.current?.abort();
    const current = new AbortController();
    request.current = current;
    setOpeningId(id);
    setFailedId("");
    try {
      const job = await load(id);
      if (!current.signal.aborted) onOpen(job);
    } catch {
      if (!current.signal.aborted) setFailedId(id);
    } finally {
      if (!current.signal.aborted) setOpeningId("");
    }
  }

  return { openJob, openingId, failedId };
}
