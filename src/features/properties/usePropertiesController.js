import { useEffect, useState } from "react";
import {
  createProperty,
  archiveProperty,
  getProperties,
  linkPropertyToClient,
  updateProperty,
  updatePropertyChecklistSettings,
  updatePropertyCleanerAccess,
  updatePropertyDataProvenance,
  restoreProperty,
} from "./propertyService.js";

/** Owns Property data and local mutations; the application shell owns screen and origin state. */
export function usePropertiesController({ actorUid, includeArchived = false }) {
  const [properties, setProperties] = useState([]);
  const [isReading, setIsReading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selectedProperty, setSelectedProperty] = useState(null);

  useEffect(() => {
    let isCurrent = true;
    setIsReading(true);
    setHasError(false);

    async function loadProperties() {
      try {
        const loadedProperties = await getProperties({ includeArchived });

        if (isCurrent) {
          setProperties(loadedProperties);
        }
      } catch {
        if (isCurrent) {
          setHasError(true);
        }
      } finally {
        if (isCurrent) {
          setIsReading(false);
        }
      }
    }

    loadProperties();

    return () => {
      isCurrent = false;
    };
  }, [includeArchived, attempt]);

  function clearProperty() {
    setSelectedProperty(null);
  }

  function openProperty(property) {
    setSelectedProperty(property);
  }

  async function saveProperty(values) {
    const property = await createProperty(values);
    setProperties((currentProperties) => [...currentProperties, property]);
    return property;
  }

  /** A save can answer after another house was opened: that one stays on screen. */
  function replaceProperty(property, propertyUpdate) {
    const updatedProperty = { ...property, ...propertyUpdate };
    const replace = (current) => (current?.id === updatedProperty.id ? updatedProperty : current);
    setSelectedProperty(replace);
    setProperties((currentProperties) => currentProperties.map(replace));
    return updatedProperty;
  }

  async function linkClient(property, client) {
    return replaceProperty(property, await linkPropertyToClient(property.id, client));
  }

  async function savePropertyEdit(property, values) {
    return replaceProperty(property, await updateProperty(property.id, values));
  }

  async function saveDataProvenance(property, dataProvenance) {
    return replaceProperty(property, await updatePropertyDataProvenance(property.id, dataProvenance, actorUid));
  }

  /** FB07: per-Property checklist template for checklists created afterwards. */
  async function saveChecklistSettings(property, checklistSettings) {
    return replaceProperty(property, await updatePropertyChecklistSettings(property.id, checklistSettings));
  }

  /** FB01: access details shared with the assigned cleaner. */
  async function saveCleanerAccess(property, access) {
    return replaceProperty(property, await updatePropertyCleanerAccess(property.id, access, actorUid));
  }

  async function archive(property) {
    await archiveProperty(property.id, actorUid);
    setProperties((current) => current.filter((item) => item.id !== property.id));
  }

  async function restore(property) {
    await restoreProperty(property.id, actorUid);
    return replaceProperty(property, { archivedAt: null });
  }

  return {
    directory: {
      properties,
      // A loaded list stays on screen while it refreshes, and when that fails.
      isLoading: isReading && properties.length === 0,
      isRefreshing: isReading && properties.length > 0,
      hasError,
      retry: () => setAttempt((current) => current + 1),
    },
    selection: { selectedProperty, clearProperty, openProperty },
    saveProperty,
    savePropertyEdit,
    linkClient,
    saveDataProvenance,
    saveChecklistSettings,
    saveCleanerAccess,
    archive,
    restore,
  };
}
