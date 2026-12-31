import { useCallback, useEffect, useRef, useState } from "react";
import { cleanerMessagingWorkerPath, cleanerPushReceiptEvent } from "./cleanerPushBinding.js";
import { Icon } from "../../components/Icon.jsx";
import { LoadingList } from "../../components/LoadingList.jsx";
import { formatCreatedAt, formatDate, formatServiceTime, removedServiceLabel, removedServiceParts } from "../../lib/presentation.js";
import { RescheduleResponse } from "../cleaner-hub/RescheduleResponse.jsx";
import { inboxMessage } from "./notificationInboxMessages.js";
import { notificationInboxEnabled } from "./notificationInboxMode.js";
import { notificationInboxService } from "./notificationInboxService.js";

const pageSize = 25;
const empty = { items: [], loadedUnreadCount: 0, hasOlder: false, nextCursor: null, loadingOlder: false };

function unreadCount(items) {
  return items.filter((item) => item.read === false).length;
}

function noticeWithResponse(item, state, revision) {
  if (!item.reschedule || item.reschedule.scheduleRevision !== revision) return item;
  if (state === "DECLINED") {
    const { jobId, ...notice } = item;
    return { ...notice, serviceLabel: null, openable: false, reschedule: { state, scheduleRevision: revision } };
  }
  if (state === "CONFIRMED") return { ...item, reschedule: { ...item.reschedule, state } };
  return { ...item, rescheduleBusy: state === "sending" || state === "stale" };
}

export function useNotificationInbox({ role, sessionKey, service = notificationInboxService, scheduleResponses }) {
  const enabled = notificationInboxEnabled();
  const [snapshot, setSnapshot] = useState({ sessionKey: null, state: "loading", ...empty });
  const current = useRef(null);
  const load = useCallback(async (cursor = null) => {
    const request = current.current;
    if (!request || request.sessionKey !== sessionKey) return;
    if (request.loading) {
      // Coalesce refreshes that arrive during either kind of page load.
      if (cursor === null) request.refreshAfterPage = true;
      return;
    }
    request.loading = true;
    if (cursor) setSnapshot((previous) => ({ ...previous, loadingOlder: true }));
    const version = request.version;
    try {
      const data = await service.list(role, { pageSize, ...(cursor ? { cursor } : {}) });
      if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.unreadCount)) throw new Error("Inbox response missing.");
      if (request === current.current && version === request.version) {
        setSnapshot((previous) => {
          const prior = cursor && previous.sessionKey === sessionKey ? previous.items : [];
          const loaded = new Map(prior.map((item) => [item.id, item]));
          data.items.forEach((item) => loaded.set(item.id, item));
          const items = [...loaded.values()];
          return {
            sessionKey, state: "ready", items, loadedUnreadCount: unreadCount(items),
            hasOlder: data.hasOlder === true, nextCursor: typeof data.nextCursor === "string" ? data.nextCursor : null,
            loadingOlder: false,
          };
        });
      }
    } catch {
      // Drop stale details on a failed refresh or page request, including revoked access.
      if (request === current.current && version === request.version) setSnapshot({ sessionKey, state: "error", ...empty });
    } finally {
      request.loading = false;
      if (request === current.current) {
        setSnapshot((previous) => previous.loadingOlder ? { ...previous, loadingOlder: false } : previous);
        if (request.refreshAfterPage) {
          request.refreshAfterPage = false;
          void load();
        }
      }
    }
  }, [role, sessionKey, service]);
  const refresh = useCallback(() => load(), [load]);

  useEffect(() => {
    if (!enabled || !sessionKey) return undefined;
    const request = { sessionKey, version: 0, loading: false };
    current.current = request;
    void refresh();
    let lastResume = Date.now();
    const resume = () => {
      if (document.visibilityState === "hidden" || navigator.onLine === false || Date.now() - lastResume < 1000) return;
      lastResume = Date.now();
      void refresh();
    };
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    const worker = role === "CLEANER" ? navigator.serviceWorker : null;
    const onPush = (event) => {
      if (event.data?.type === cleanerPushReceiptEvent
        && event.source?.scriptURL === new URL(cleanerMessagingWorkerPath, window.location.origin).href) void refresh();
    };
    worker?.addEventListener?.("message", onPush);
    return () => {
      if (request === current.current) current.current = null;
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      worker?.removeEventListener?.("message", onPush);
    };
  }, [enabled, refresh, role, sessionKey]);

  async function action(method, id, fields) {
    const request = current.current;
    if (!request || request.sessionKey !== sessionKey) return { state: "superseded" };
    let result;
    try {
      result = await (fields ? service[method](role, id, fields) : service[method](role, id));
    } catch (error) {
      if (request !== current.current) return { state: "superseded" };
      if (["functions/permission-denied", "functions/unauthenticated"].includes(error?.code)) {
        request.version += 1;
        setSnapshot({ sessionKey, state: "error", ...empty });
      }
      throw error;
    }
    if (request !== current.current) return { state: "superseded" };
    if (method === "respondToReschedule" && ["CONFIRMED", "DECLINED"].includes(result?.state)) {
      request.version += 1;
      setSnapshot(previous => ({
        ...previous,
        items: previous.items.map(item => item.id === id ? noticeWithResponse(item, result.state, result.scheduleRevision) : item),
      }));
    }
    if (["read", "opened", "unavailable"].includes(result?.state)) {
      request.version += 1;
      setSnapshot((previous) => {
        const items = previous.items.map((item) => item.id !== id ? item : result.state === "unavailable"
          ? { ...item, serviceLabel: null, automaticOffer: null, linkConfirmation: null, reschedule: null, openable: false } : { ...item, read: true });
        return { ...previous, items, loadedUnreadCount: unreadCount(items) };
      });
    }
    return result;
  }

  const data = enabled && snapshot.sessionKey === sessionKey ? snapshot : { state: "loading", ...empty };
  const items = scheduleResponses?.byJob.size ? data.items.map(item => {
    const reply = item.jobId && scheduleResponses.byJob.get(item.jobId);
    return reply ? noticeWithResponse(item, reply.state, reply.revision) : item;
  }) : data.items;
  function respondToReschedule(id, fields) {
    const send = () => action("respondToReschedule", id, fields);
    const item = items.find(notice => notice.id === id);
    if (scheduleResponses && item?.jobId && item.reschedule?.scheduleRevision === fields.scheduleRevision) {
      return scheduleResponses.submit({ jobId: item.jobId, revision: fields.scheduleRevision, propertyName: item.serviceLabel }, send);
    }
    return send();
  }
  return {
    ...data, items, refresh,
    loadOlder: () => data.nextCursor && load(data.nextCursor),
    mark: (id) => action("mark", id), open: (id) => action("open", id),
    // Approved on this device: the Home stops asking before the next list arrives.
    settleReview: (id) => setSnapshot((previous) => ({
      ...previous, items: previous.items.map((item) => item.id === id ? { ...item, reviewPending: false } : item),
    })),
    respondToReschedule: role === "CLEANER" ? respondToReschedule : null,
  };
}

// Only the newest page is loaded. With older pages left, a count is "at least"
// (N+). Zero unread in the loaded page shows no badge: an older unread notice
// is not worth a permanent "0+".
function unreadLabel(language, { loadedUnreadCount, hasOlder }) {
  if (!loadedUnreadCount) return inboxMessage(language, "inbox.noneUnread");
  return inboxMessage(language, hasOlder ? "inbox.unreadAtLeast" : "inbox.unreadCount", { count: loadedUnreadCount });
}

export function NotificationInboxBadge({ inbox, language, className }) {
  if (inbox.state !== "ready" || !inbox.loadedUnreadCount) return null;
  return (
    <>
      <span className={className} aria-hidden="true">{inbox.loadedUnreadCount}{inbox.hasOlder && "+"}</span>
      <span className="visually-hidden">{unreadLabel(language, inbox)}</span>
    </>
  );
}

export function NotificationInbox({ inbox, language, onOpen, restore = null, onRestored, onPosition }) {
  const t = (key, params) => inboxMessage(language, key, params);
  const [filter, setFilter] = useState(restore?.filter || "all");
  // Returning from a notice: the same filter, the same place in the list, and a one-time notice.
  const [notice] = useState(restore?.notice || null);
  const pendingScroll = useRef(Number.isFinite(restore?.scrollY) ? restore.scrollY : null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const mounted = useRef(false);
  const items = inbox.items.filter(({ read }) => filter === "all" || (filter === "read") === read);
  useEffect(() => { void inbox.refresh(); }, [inbox.refresh]);
  useEffect(() => {
    if (!restore) return;
    if (pendingScroll.current !== null) {
      if (inbox.items.length === 0) return;
      window.scrollTo({ top: pendingScroll.current, behavior: "auto" });
      pendingScroll.current = null;
    }
    onRestored?.();
  }, [restore, inbox.items.length, onRestored]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function act(method, id) {
    setError(null);
    setBusyId(id);
    try {
      const result = await inbox[method](id);
      if (!mounted.current || result?.state === "superseded") return;
      if (method === "open") {
        if (result?.state !== "opened") {
          setError("inbox.targetUnavailable");
        } else {
          // This is a presentation hint only: the authorized server response
          // remains the sole source of the destination and current Job id.
          const type = inbox.items.find((item) => item.id === id)?.type;
          const initialFocus = { CLEANER_INTERESTED: "interest", CHECKLIST_READY_FOR_REVIEW: "checklist" }[type];
          onPosition?.({ scrollY: window.scrollY, filter });
          const opened = result.destination?.kind === "JOB" && initialFocus
            ? await onOpen(result.destination, { initialFocus })
            : await onOpen(result.destination);
          if (opened === false) setError("inbox.targetUnavailable");
        }
      } else if (result?.state !== "read") {
        setError("inbox.actionError");
      }
    } catch {
      if (mounted.current) setError("inbox.actionError");
    } finally {
      if (mounted.current) setBusyId(null);
    }
  }

  async function respond(item, decision) {
    setError(null);
    setBusyId(item.id);
    try {
      const result = await inbox.respondToReschedule(item.id, { decision, scheduleRevision: item.reschedule.scheduleRevision });
      if (mounted.current && result?.state !== "superseded" && !["CONFIRMED", "DECLINED"].includes(result?.state)) {
        setError("inbox.actionError");
      }
    } catch (error) {
      if (!mounted.current) return;
      if (error?.details?.reason === "stale-schedule") {
        setError("inbox.reschedule.stale");
        await inbox.refresh();
      } else {
        setError("inbox.actionError");
      }
    } finally {
      if (mounted.current) setBusyId(null);
    }
  }

  const counts = {
    all: inbox.items.length,
    unread: inbox.items.filter(({ read }) => !read).length,
    read: inbox.items.filter(({ read }) => read).length,
  };

  return (
    <section className="panel cf-inbox" aria-labelledby="notification-inbox-title">
      <header className="cf-page-header cf-inbox__header">
        <div className="cf-page-header__text">
          <h2 className="panel__title" id="notification-inbox-title">{t("inbox.title")}</h2>
          {inbox.state === "ready" && <p className="cf-page-context" role="status">{unreadLabel(language, inbox)}</p>}
        </div>
        <button type="button" className="button button--small" onClick={inbox.refresh}>
          <Icon name="refresh" size={16} /><span>{t("inbox.refresh")}</span>
        </button>
      </header>
      <div className="cf-segmented" role="group" aria-label={t("inbox.filter")}>
        {["all", "unread", "read"].map((key) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
          <span>{t(`inbox.filter.${key}`)}</span>
          {inbox.state === "ready" && <span className="cf-segmented__count" aria-hidden="true">{counts[key]}</span>}
        </button>)}
      </div>
      {notice && <p className="cf-inbox__note" role="status"><Icon name="checkCircle" size={16} />{t(notice)}</p>}
      {inbox.state === "loading" && <LoadingList message={t("inbox.loading")} rows={3} />}
      {inbox.state === "error" && <div className="cf-banner cf-banner--risk" role="alert">
        <Icon name="alert" size={18} /><p>{t("inbox.loadError")}</p>
      </div>}
      {error && <div className="cf-banner cf-banner--risk" role="alert"><Icon name="alert" size={18} /><p>{t(error)}</p></div>}
      {inbox.state === "ready" && !items.length && <p className="cf-empty cf-inbox__empty"><Icon name="inbox" size={20} />{t("inbox.empty")}</p>}
      {items.length > 0 && (
        <ul className="cf-inbox__list">
          {items.map((item) => {
            const look = item.type === "CLEANERS_REMINDED" && item.notReached > 0
              ? { ...noticeLooks.CLEANERS_REMINDED, tone: "attention" } : noticeLook(item.type);
            const removedLabel = ["UNASSIGNED", "CANCELLED"].includes(item.type) && removedServiceLabel(item.removedService, language);
            const automatic = item.openable ? item.automaticOffer : null;
            const linkConfirmation = item.openable && item.linkConfirmation?.confirmationChannel === "WHATSAPP_LINK"
              ? item.linkConfirmation : null;
            const schedule = automatic?.scheduledDate
              ? [formatDate(automatic.scheduledDate, null, language), formatServiceTime(automatic.scheduledStart, language)].filter(Boolean).join(" · ")
              : null;
            const decision = item.reschedule?.state;
            const isReviewed = item.reviewPending === false;
            // It opens the earliest service. When that one is no longer hers, the others can still be.
            const isSeveralAssigned = Boolean(item.serviceCount) && item.type === "ASSIGNED";
            return (
              <li key={item.id} className={`cf-notice cf-tone--${look.tone}${item.read ? "" : " is-unread"}`}>
                <span className="cf-notice__icon" aria-hidden="true"><Icon name={look.icon} size={20} /></span>
                <div className="cf-notice__body">
                  <div className="cf-notice__meta">
                    {!item.read && <span className="cf-notice__state">{t("inbox.unread")}</span>}
                    {Number.isFinite(item.createdAtMs) && <time dateTime={new Date(item.createdAtMs).toISOString()}>{formatCreatedAt(item.createdAtMs, language, { timeZone: "America/Los_Angeles" })}</time>}
                  </div>
                  <h3>{item.serviceCount ? t(`inbox.event.${item.type}.several`, { count: item.serviceCount }) : t(`inbox.event.${item.type}`)}</h3>
                  {item.type === "CLEANERS_REMINDED" && <p>{[
                    item.reached > 0 && t("inbox.reached", { count: item.reached }),
                    item.notReached > 0 && t("inbox.missed", { names: missedNames(item, language, t) }),
                  ].filter(Boolean).join(" ")}</p>}
                  {removedLabel && <RemovedServiceLines t={t} service={item.removedService} isFirst={Boolean(item.serviceCount)} language={language} />}
                  {item.serviceLabel && <p className="cf-notice__service">{item.serviceLabel}</p>}
                  {isSeveralAssigned && <p>{t(item.openable ? "inbox.several.onSchedule" : "inbox.several.stillOnSchedule")}</p>}
                  {linkConfirmation ? <p>{linkConfirmation.cleanerLabel
                    ? t("inbox.linkConfirmation.cleaner", { cleaner: linkConfirmation.cleanerLabel })
                    : t("inbox.linkConfirmation.generic")}</p>
                    : automatic?.cleanerLabel && <p>{t(item.type.startsWith("PAY_") ? "inbox.payCleaner" : "inbox.automatic.assignee", { cleaner: automatic.cleanerLabel })}</p>}
                  {schedule && <p className="cf-notice__service">{schedule}</p>}
                  {item.reschedule && <RescheduleResponse key={item.reschedule.scheduleRevision} language={language}
                    reschedule={item.reschedule} disabled={busyId !== null || item.rescheduleBusy}
                    onAnswer={inbox.respondToReschedule ? decision => respond(item, decision) : undefined} />}
                  {!item.openable && !removedLabel && !isSeveralAssigned && decision !== "DECLINED" && <p className="cf-notice__unavailable">{t(item.type === "PUSH_TEST" ? "inbox.testNotice" : "inbox.targetUnavailable")}</p>}
                </div>
                <div className="cf-notice__actions">
                  {item.openable && <button type="button" className={`button${item.read || isReviewed ? "" : " button--primary"}`} disabled={busyId !== null} onClick={() => act("open", item.id)}>
                    {t(isReviewed ? "inbox.action.viewChecklist" : look.action)}
                  </button>}
                  {!item.read && <button type="button" className="button button--text" disabled={busyId !== null} onClick={() => act("mark", item.id)}>{t("inbox.markRead")}</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {inbox.nextCursor && <button type="button" className="button cf-inbox__older" disabled={inbox.loadingOlder}
        onClick={inbox.loadOlder}>{t(inbox.loadingOlder ? "inbox.loading" : "inbox.loadOlder")}</button>}
    </section>
  );
}

const noticeLooks = {
  PAY_QUESTION: { icon: "dollar", tone: "attention", action: "inbox.action.answerPay" },
  PAY_ACCEPTED: { icon: "dollar", tone: "success", action: "inbox.action.openJob" },
  PAY_DECLINED: { icon: "dollar", tone: "attention", action: "inbox.action.openJob" },
  VISIT_TOMORROW: { icon: "calendar", tone: "info", action: "inbox.action.openSchedule" },
  CLEANERS_REMINDED: { icon: "bell", tone: "info", action: "inbox.action.openDashboard" },
  CLEANER_INTERESTED: { icon: "userCheck", tone: "attention", action: "inbox.action.reviewInterested" },
  CHECKLIST_READY_FOR_REVIEW: { icon: "clipCheck", tone: "attention", action: "inbox.action.reviewChecklist" },
  ASSIGNMENT_CONFIRMED: { icon: "checkCircle", tone: "success", action: "inbox.action.openJob" },
  AUTO_ASSIGNMENT_CONFIRMED: { icon: "checkCircle", tone: "success", action: "inbox.action.openJob" },
  AUTO_OFFER_BATCH_FILLED: { icon: "checkCircle", tone: "success", action: "inbox.action.openJob" },
  TOMORROW_19: { icon: "calendar", tone: "info", action: "inbox.action.openDashboard" },
  TODAY_07: { icon: "calendar", tone: "info", action: "inbox.action.openDashboard" },
  NEW_OFFER: { icon: "send", tone: "attention", action: "inbox.action.openOffer" },
  OFFER_REMINDER: { icon: "send", tone: "attention", action: "inbox.action.openOffer" },
  AUTO_ASSIGNED: { icon: "checkCircle", tone: "success", action: "inbox.action.openJob" },
  ASSIGNED: { icon: "checkCircle", tone: "success", action: "inbox.action.openJob" },
  RESCHEDULED: { icon: "clock", tone: "warning", action: "inbox.action.openJob" },
  RESCHEDULE_DECLINED: { icon: "userX", tone: "attention", action: "inbox.action.openJob" },
  CANCELLED: { icon: "x", tone: "risk", action: "inbox.open" },
  UNASSIGNED: { icon: "userX", tone: "risk", action: "inbox.open" },
  PUSH_TEST: { icon: "bell", tone: "info", action: "inbox.open" },
};

function noticeLook(type) {
  return noticeLooks[type] || { icon: "bell", tone: "neutral", action: "inbox.open" };
}

/** `isFirst`: the notice speaks for several services, and this is the earliest. */
function RemovedServiceLines({ t, service, isFirst, language }) {
  const { when, where } = removedServiceParts(service, language);
  return (
    <>
      {when && <p className="cf-notice__when">{t(isFirst ? "inbox.several.from" : "inbox.removedService.when", { when })}</p>}
      {where && <p className="cf-notice__service cf-notice__service--full">{where}</p>}
    </>
  );
}

/** The notice keeps a few names: the others are counted. */
function missedNames({ names = [], notReached }, language, t) {
  if (!names.length) return String(notReached);
  const others = notReached - names.length;
  return new Intl.ListFormat(language).format(others > 0 ? [...names, t("inbox.more", { count: others })] : names);
}
