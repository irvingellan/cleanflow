import { useEffect, useRef, useState } from "react";
import {
  isManagerLoadDiagnosticsPath,
  isWeeklyClosePreviewPath,
} from "../../app/entryRoute.js";

// How deep each screen is: the menu's own screens are 0, a record or report is
// 1, a form over it is 2, the service is 3 and what opens from a service is above.
const screenLevels = {
  dashboard: 0,
  "job-list": 0,
  "property-list": 0,
  "cleaner-list": 0,
  "client-list": 0,
  "payout-list": 0,
  "dev-center": 0,
  "notification-inbox": 0,
  "create-cleaning": 2,
  "property-create": 2,
  "property-edit": 2,
  "property-link-client": 2,
  "cleaner-create": 2,
  "cleaner-edit": 2,
  "client-create": 2,
  "client-edit": 2,
  "client-statement": 2,
  "job-detail": 3,
  "offer-cleaners": 4,
  "checklist-run": 4,
  "cleaner-job": 4,
  "issue-form": 5,
  "issue-success": 5,
};

export function screenLevel(view) {
  return screenLevels[view] ?? 1;
}

/** The manager's current view and section, where a detail was opened from, and the address of the URL-entered views. */
export function useManagerNavigation() {
  const [activeSection, setActiveSection] = useState(() => (
    isManagerLoadDiagnosticsPath() ? "dev-center" : isWeeklyClosePreviewPath() ? "payouts" : "dashboard"
  ));
  const [view, setView] = useState(() => (
    isManagerLoadDiagnosticsPath() ? "load-time-diagnostics" : isWeeklyClosePreviewPath() ? "weekly-close-preview" : "dashboard"
  ));
  const homeNoticeRequest = useRef(0);
  const currentView = useRef(view);
  if (currentView.current !== view) {
    currentView.current = view;
    homeNoticeRequest.current += 1;
  }
  useEffect(() => () => { homeNoticeRequest.current += 1; }, []);
  // A save or a removal can answer after the person went somewhere else. What it does
  // next asks this first: true while the screen that started it is still the open one.
  const visit = homeNoticeRequest.current;
  const isStillOpen = () => homeNoticeRequest.current === visit;
  const [jobDetailOrigin, setJobDetailOrigin] = useState("jobs");
  const [jobDetailInitialFocus, setJobDetailInitialFocus] = useState(null);
  const [jobsScrollRestore, setJobsScrollRestore] = useState(null);
  const [propertyDetailOrigin, setPropertyDetailOrigin] = useState("properties");
  // The menu screen the new-service form was opened on: `{ view, section }`, or null for Services.
  const [newJobOrigin, setNewJobOrigin] = useState(null);

  // The address follows the screen, also when the browser steps back to an entry with another one.
  useEffect(() => {
    function keepAddress() {
      const isWeeklyClose = view === "weekly-close-preview";
      if (isWeeklyClose && !isWeeklyClosePreviewPath()) {
        window.history.replaceState(window.history.state, "", "/weekly-close-preview");
      }
      if ((!isWeeklyClose && isWeeklyClosePreviewPath())
        || (view !== "load-time-diagnostics" && isManagerLoadDiagnosticsPath())) {
        window.history.replaceState(window.history.state, "", "/");
      }
    }
    keepAddress();
    window.addEventListener("popstate", keepAddress);
    return () => window.removeEventListener("popstate", keepAddress);
  }, [view]);

  function showPropertyClientLink() {
    setView("property-link-client");
  }

  function showEditProperty() {
    setView("property-edit");
  }

  function showEditClient() {
    setView("client-edit");
  }

  return {
    activeSection,
    setActiveSection,
    view,
    setView,
    homeNoticeRequest,
    currentView,
    isStillOpen,
    jobDetailOrigin,
    setJobDetailOrigin,
    jobDetailInitialFocus,
    setJobDetailInitialFocus,
    jobsScrollRestore,
    setJobsScrollRestore,
    propertyDetailOrigin,
    setPropertyDetailOrigin,
    newJobOrigin,
    setNewJobOrigin,
    showPropertyClientLink,
    showEditProperty,
    showEditClient,
  };
}
