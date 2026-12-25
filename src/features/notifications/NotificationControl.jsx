import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon.jsx";
import { useTranslation } from "../../i18n/translations.js";
import {
  enablePushNotifications,
  getCachedFcmRegistrationState,
  getPushChannelDiagnostics,
  refreshPushNotifications,
  testCurrentDeviceNotifications,
} from "./notificationService.js";
import { reportCurrentManagerNotificationHealth } from "./notificationHealthReporter.js";

// What the row says in each state, and the one thing that can be done about it.
const states = {
  checking: { label: "notifications.checking" },
  unavailable: { label: "notifications.unavailable", note: "notifications.currentDeviceUnsupported", action: "notifications.checkAgain" },
  denied: { label: "notifications.denied", note: "notifications.deniedGuidance", action: "notifications.checkAgain" },
  ready: { label: "notifications.off", action: "notifications.enable" },
  enabling: { label: "notifications.enabling", action: "notifications.enable" },
  enabled: { label: "notifications.enabled", action: "notifications.currentDeviceTest" },
  incomplete: { label: "notifications.incomplete", action: "notifications.finish" },
  error: { label: "notifications.error", action: "common.retry" },
};

const stateAfterTest = {
  "fcm-accepted": "enabled",
  "permission-blocked": "denied",
  "permission-default": "ready",
  unsupported: "unavailable",
  "registration-failed": "error",
  "fcm-rejected": "error",
  unauthorized: "error",
};

const testResults = {
  "permission-default": "notifications.currentDevicePermissionDefault",
  "registration-failed": "notifications.currentDeviceRegistrationFailed",
  "fcm-rejected": "notifications.currentDeviceRejected",
  "fcm-accepted": "notifications.currentDeviceAccepted",
  unknown: "notifications.currentDeviceUnknown",
  cooldown: "notifications.currentDeviceCooldown",
  unauthorized: "notifications.currentDeviceUnauthorized",
};

/** Notifications of this device in one row of the account panel. */
export function NotificationControl({ userId }) {
  const rowId = useId();
  const { language, translate } = useTranslation();
  const [state, setState] = useState("checking");
  const [testResult, setTestResult] = useState(null);
  const [isTesting, setIsTesting] = useState(false);
  const [isActionPending, setIsActionPending] = useState(false);
  const currentUserRef = useRef(userId);
  const previousUserRef = useRef(userId);
  const operationRef = useRef(0);
  const busyRef = useRef(false);
  currentUserRef.current = userId;

  useEffect(() => () => { operationRef.current += 1; }, []);

  useEffect(() => {
    let isCurrent = true;
    if (previousUserRef.current !== userId) {
      previousUserRef.current = userId;
      operationRef.current += 1;
      busyRef.current = false;
      setState("checking");
      setTestResult(null);
      setIsTesting(false);
      setIsActionPending(false);
    }
    const operation = operationRef.current;

    async function checkPushNotifications() {
      try {
        const result = await getPushChannelDiagnostics(userId);
        if (isCurrent && operation === operationRef.current && !busyRef.current) {
          setState(result.state);
          void reportCurrentManagerNotificationHealth();
        }
      } catch {
        if (isCurrent && operation === operationRef.current && !busyRef.current) {
          setState("error");
          void reportCurrentManagerNotificationHealth();
        }
      }
    }

    checkPushNotifications();
    return () => {
      isCurrent = false;
    };
  }, [language, userId]);

  useEffect(() => {
    let isCurrent = true;
    let inFlight = false;
    let lastRefreshAt = Date.now();
    async function refreshOnResume() {
      if (!isCurrent || !userId || currentUserRef.current !== userId || busyRef.current || inFlight
        || document.visibilityState !== "visible" || navigator.onLine !== true
        || globalThis.Notification?.permission !== "granted" || Date.now() - lastRefreshAt < 60_000) return;
      lastRefreshAt = Date.now();
      inFlight = true;
      const operation = operationRef.current;
      try {
        // Existing granted FCM enrollment only. No prompt, test send or dormant
        // OneSignal initialization/identity traffic is added by lifecycle events.
        const result = await refreshPushNotifications({ userId });
        if (!isCurrent || currentUserRef.current !== userId || operation !== operationRef.current || busyRef.current) return;
        if (result.state === "registered") setState("enabled");
        else if (["error", "unavailable"].includes(result.state)) setState(result.state);
        void reportCurrentManagerNotificationHealth();
      } catch {
        // A resume failure remains best effort; the explicit recovery action stays available.
      } finally {
        inFlight = false;
      }
    }
    window.addEventListener("focus", refreshOnResume);
    window.addEventListener("online", refreshOnResume);
    document.addEventListener("visibilitychange", refreshOnResume);
    return () => {
      isCurrent = false;
      window.removeEventListener("focus", refreshOnResume);
      window.removeEventListener("online", refreshOnResume);
      document.removeEventListener("visibilitychange", refreshOnResume);
    };
  }, [userId]);

  function beginAction() {
    if (busyRef.current) return null;
    busyRef.current = true;
    setIsActionPending(true);
    return ++operationRef.current;
  }

  function isCurrentAction(operation) {
    return operation === operationRef.current && currentUserRef.current === userId;
  }

  function finishAction(operation) {
    if (!isCurrentAction(operation)) return;
    busyRef.current = false;
    setIsActionPending(false);
    setIsTesting(false);
    void reportCurrentManagerNotificationHealth();
  }

  async function enableNotifications() {
    const operation = beginAction();
    if (operation === null) return;
    setTestResult(null);
    setState("enabling");

    try {
      const result = await enablePushNotifications({ userId });
      if (!isCurrentAction(operation)) return;
      setState(result.state);
      if (result.state === "ready") setTestResult("permission-default");
    } catch {
      if (isCurrentAction(operation)) setState("error");
    } finally {
      finishAction(operation);
    }
  }

  async function recheckNotifications() {
    const operation = beginAction();
    if (operation === null) return;
    setTestResult(null);
    setState("checking");

    try {
      const result = await getPushChannelDiagnostics(userId);
      if (isCurrentAction(operation)) setState(result.state);
    } catch {
      // A provider failure after the user changes browser settings is not
      // evidence that permission is still denied.
      if (isCurrentAction(operation)) {
        setState(globalThis.Notification?.permission === "denied" ? "denied" : "error");
      }
    } finally {
      finishAction(operation);
    }
  }

  /** Sends a test. On a device that is not on yet, this is also the way to recover it. */
  async function testNotifications() {
    const operation = beginAction();
    if (operation === null) return;
    const wasOn = state === "enabled";
    setTestResult(null);
    if (wasOn) setIsTesting(true);
    else setState("enabling");

    try {
      // Invoke directly from the click: the service must retain the permission user gesture.
      const result = await testCurrentDeviceNotifications();
      if (!isCurrentAction(operation)) return;
      setTestResult(result.state);
      // A test with no clear answer still leaves the device on, if it got to register.
      setState(stateAfterTest[result.state] || (getCachedFcmRegistrationState() === "registered" ? "enabled" : "error"));
    } catch {
      if (!isCurrentAction(operation)) return;
      setTestResult("unknown");
      if (!wasOn) setState("error");
    } finally {
      finishAction(operation);
    }
  }

  const { label, note, action } = states[state];
  // The first tap turns them on. After a failure, the next one goes through the
  // test: it asks for the permission right from the tap and renews a stale registration.
  const run = note ? recheckNotifications
    : state === "ready" && !testResult ? enableNotifications
      : testNotifications;
  const noteLabel = note || testResults[testResult];

  return (
    <div className="notification-control">
      <div className="cf-field-row">
        <span>
          <Icon name="bell" size={20} />
          <span id={rowId}>
            {translate("shell.notifications")} <small role="status">{translate(label)}</small>
          </span>
        </span>
        {action && (
          <button className="button button--small" type="button" aria-describedby={rowId} aria-busy={isTesting}
            disabled={isActionPending} onClick={run}>
            {translate(isTesting ? "notifications.currentDeviceTesting" : action)}
          </button>
        )}
      </div>
      {noteLabel && <p className="notification-control__note" role="status">{translate(noteLabel)}</p>}
    </div>
  );
}
