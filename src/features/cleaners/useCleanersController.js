import { useEffect, useState } from "react";
import {
  createCleaner,
  archiveCleaner,
  getAllCleaners,
  updateCleaner,
  updateCleanerDataProvenance,
  restoreCleaner,
} from "./cleanerService.js";

/**
 * Owns Cleaner directory and profile state. The application shell still owns
 * the current screen and cross-feature navigation origins.
 */
export function useCleanersController({ view, actorUid, includeArchived = false }) {
  const [directoryCleaners, setDirectoryCleaners] = useState([]);
  const [isLoadingDirectory, setIsLoadingDirectory] = useState(false);
  const [hasDirectoryError, setHasDirectoryError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selectedCleaner, setSelectedCleaner] = useState(null);
  const [savedCleaner, setSavedCleaner] = useState(null);

  useEffect(() => {
    if (view !== "cleaner-list") {
      return undefined;
    }

    let isCurrent = true;
    setIsLoadingDirectory(true);
    setHasDirectoryError(false);

    async function loadDirectoryCleaners() {
      try {
        const cleaners = await getAllCleaners({ includeArchived });

        if (isCurrent) {
          setDirectoryCleaners(cleaners);
        }
      } catch {
        if (isCurrent) {
          setHasDirectoryError(true);
        }
      } finally {
        if (isCurrent) {
          setIsLoadingDirectory(false);
        }
      }
    }

    loadDirectoryCleaners();

    return () => {
      isCurrent = false;
    };
  }, [view, includeArchived, attempt]);

  function clearCleaner() {
    setSelectedCleaner(null);
    setSavedCleaner(null);
  }

  function openCleaner(cleaner) {
    setSelectedCleaner(cleaner);
    setSavedCleaner(null);
  }

  function clearSavedCleaner() {
    setSavedCleaner(null);
  }

  /** A save can answer after another cleaner was opened: that one stays on screen. */
  function replaceCleaner(cleaner, cleanerUpdate) {
    const updatedCleaner = { ...cleaner, ...cleanerUpdate };
    const isUpdated = (current) => current?.id === updatedCleaner.id;
    setSelectedCleaner((current) => (isUpdated(current) ? updatedCleaner : current));
    setDirectoryCleaners((currentCleaners) => currentCleaners.map((current) =>
      isUpdated(current) ? { ...current, ...updatedCleaner } : current,
    ));
    return updatedCleaner;
  }

  async function saveCleaner(cleaner, values) {
    const savedProfile = cleaner
      ? await updateCleaner(cleaner.id, values)
      : await createCleaner(values);

    if (!cleaner) {
      const createdCleaner = { ...savedProfile, wasCreated: true };
      setSavedCleaner(createdCleaner);
      return createdCleaner;
    }

    // Preserve the existing document ID and local legacy fields while reflecting the edit.
    const savedUpdate = { ...replaceCleaner(cleaner, savedProfile), wasCreated: false };
    setSavedCleaner(savedUpdate);
    return savedUpdate;
  }

  async function saveDataProvenance(cleaner, dataProvenance) {
    return replaceCleaner(cleaner, await updateCleanerDataProvenance(cleaner.id, dataProvenance, actorUid));
  }

  async function archive(cleaner) {
    await archiveCleaner(cleaner.id, actorUid);
    setDirectoryCleaners((current) => current.filter((item) => item.id !== cleaner.id));
  }

  async function restore(cleaner) {
    await restoreCleaner(cleaner.id, actorUid);
    return replaceCleaner(cleaner, { archivedAt: null });
  }

  return {
    directory: {
      cleaners: directoryCleaners,
      // A loaded list stays on screen while it refreshes, and when that fails.
      isLoading: isLoadingDirectory && directoryCleaners.length === 0,
      isRefreshing: isLoadingDirectory && directoryCleaners.length > 0,
      hasError: hasDirectoryError,
      retry: () => setAttempt((current) => current + 1),
    },
    profile: {
      selectedCleaner,
      savedCleaner,
      clearCleaner,
      openCleaner,
      clearSavedCleaner,
      saveCleaner,
      saveDataProvenance,
      archive,
      restore,
    },
  };
}
