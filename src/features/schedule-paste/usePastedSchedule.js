import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { withReadDeadline } from "../../services/firebase/serverReads.js";
import { localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { archiveJob, createJob, getServicePeriodJobs } from "../jobs/jobService.js";
import { agendaPeriods, chooseHouse, reviewSchedule, rowToJobInput } from "./scheduleReview.js";
import { readScheduleText } from "./scheduleTextParser.js";

const emptyInput = { text: "", days: [], edits: {}, answers: {}, dateOrder: null };
const idleRun = { status: "idle", done: 0, total: 0, created: [], failedCount: 0, undoFailed: false };
const emptyAgenda = { key: "", jobs: [], isPartial: false, hasError: false };
const typingPause = 300;
const slowAnswer = 8_000;

/** The days she wrote on this text. "Tomorrow" counts from there, not from the day she comes back to it. */
const writtenDays = ({ text, days }) => [...new Set([...(text.trim() ? days : []), localDateKey()])];

async function readAgenda(periods, signal) {
  const reads = await withReadDeadline(Promise.all(periods.map((period) => getServicePeriodJobs(period, { signal }))));
  return { jobs: reads.flatMap(({ jobs }) => jobs), isPartial: reads.some(({ coverage }) => coverage.truncated) };
}

const isWithoutCleaner = (job) => job.operationalStatus === "UNASSIGNED";

/** Opening the screen again, not coming back from a service: an unfinished text is still there, an old result is not. */
export function forgetPastedResult(draft) {
  if (draft.current) draft.current = { input: draft.current.input };
}

/**
 * The pasted text, what it means, and the creation of the marked services.
 * The text lives in memory only: `draft` is a ref the application keeps while the manager visits another screen.
 */
export function usePastedSchedule({ properties, actorUid, draft = null }) {
  const [kept] = useState(() => draft?.current?.result ?? draft?.current);
  const [input, setInput] = useState(kept?.input ?? emptyInput);
  const [agenda, setAgenda] = useState(kept?.agenda ?? emptyAgenda);
  const [attempt, setAttempt] = useState(0);
  const [run, setRun] = useState(kept?.run ?? idleRun);
  const [undoneIds, setUndoneIds] = useState([]);
  const [isSlow, setIsSlow] = useState(false);
  const isBusy = useRef(false);
  const today = localDateKey();

  const activeProperties = useMemo(() => properties.filter((property) => property.active !== false && !property.archivedAt), [properties]);
  const parsed = useMemo(() => readScheduleText(input.text, { days: input.days, properties: activeProperties, dateOrder: input.dateOrder }),
    [input.text, input.days, input.dateOrder, activeProperties]);

  const review = (jobs) => reviewSchedule({
    services: parsed.services, properties: activeProperties, edits: input.edits, answers: input.answers, today,
    // What was undone here is not "a service deleted before".
    jobs: jobs.filter((job) => !undoneIds.includes(job.id)),
  });
  const rows = review(agenda.jobs);
  const remainingCount = rows.filter((row) => row.status !== "scheduled").length;
  const isFinished = run.status === "done" && remainingCount === 0;
  const periodsKey = JSON.stringify(agendaPeriods(rows.map((row) => row.date)));
  const agendaStatus = periodsKey === "[]" ? "idle" : agenda.key !== periodsKey ? "loading" : agenda.hasError ? "error" : "ready";

  // What happened to the created services since: a cleaner was chosen, or one was deleted.
  const createdIn = (jobs) => run.created.map((job) => jobs.find(({ id }) => id === job.id) ?? job).filter((job) => !job.archivedAt);
  const created = createdIn(agenda.jobs);
  // Undoing deletes them, so only while no cleaner can have heard of any.
  const canUndo = agendaStatus === "ready" && created.length > 0 && created.every(isWithoutCleaner);

  // A finished text does not come back on the next visit. Written before any tap can keep the result for the way back.
  useLayoutEffect(() => { if (draft) draft.current = { input: isFinished ? emptyInput : input }; }, [draft, input, isFinished]);

  useEffect(() => {
    if (periodsKey === "[]") return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      readAgenda(JSON.parse(periodsKey), controller.signal).then(
        (read) => { if (!controller.signal.aborted) setAgenda({ key: periodsKey, ...read, hasError: false }); },
        () => { if (!controller.signal.aborted) setAgenda((current) => ({ ...current, key: periodsKey, hasError: true })); },
      );
    }, typingPause);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [periodsKey, attempt]);

  // Firestore keeps waiting without a connection instead of failing, so say it.
  useEffect(() => {
    if (run.status !== "creating" && run.status !== "undoing") return undefined;
    const timer = setTimeout(() => setIsSlow(true), slowAnswer);
    return () => { clearTimeout(timer); setIsSlow(false); };
  }, [run.status, run.done]);

  function setText(text) {
    setInput((current) => ({ ...current, text, days: writtenDays(current) }));
    setRun(idleRun);
  }

  /** A second message goes below the first; after everything was created, it starts another list. */
  function addText(text) {
    setInput((current) => (isFinished || !current.text.trim()
      ? { ...emptyInput, text, days: writtenDays(emptyInput) }
      : { ...current, text: `${current.text.trimEnd()}\n${text}`, days: writtenDays(current) }));
    setRun(idleRun);
  }

  function changeRow(row, { propertyId, ...changes }) {
    setInput((current) => {
      const next = propertyId ? { ...current, ...chooseHouse(current, row, propertyId) } : current;
      if (!Object.keys(changes).length && !propertyId) return next;
      // Another house or day is another service: the mark is decided again.
      const { isSelected, ...kept } = next.edits[row.key] ?? {};
      const mark = isSelected === undefined || propertyId || changes.date ? {} : { isSelected };
      return { ...next, edits: { ...next.edits, [row.key]: { ...kept, ...mark, ...changes } } };
    });
  }

  /** She opens a created service and comes back to the others; the schedule is read again then. */
  function keepForReturn() {
    if (draft) draft.current = { ...draft.current, result: { input, run, agenda: { ...agenda, key: "" } } };
  }

  function retryAgenda() {
    setAgenda((current) => ({ ...current, key: "" }));
    setAttempt((current) => current + 1);
  }

  async function create() {
    const selected = rows.filter((row) => row.isSelected);
    if (isBusy.current || !selected.length) return;
    isBusy.current = true;
    try {
      setRun({ ...idleRun, status: "checking", total: selected.length });
      let fresh;
      try {
        fresh = await readAgenda(JSON.parse(periodsKey));
      } catch {
        setRun({ ...idleRun, status: "unchecked" });
        return;
      }
      setAgenda({ key: periodsKey, ...fresh, hasError: false });
      const now = new Map(review(fresh.jobs).map((row) => [row.key, row.existing?.id]));
      if (localDateKey() !== today || selected.some((row) => now.get(row.key) !== row.existing?.id)) {
        setRun({ ...idleRun, status: "changed" });
        return;
      }
      const created = [];
      const createdKeys = [];
      for (const [done, row] of selected.entries()) {
        setRun({ ...idleRun, status: "creating", done: done + 1, total: selected.length });
        try {
          created.push(await createJob(rowToJobInput(row)));
          createdKeys.push(row.key);
        } catch {
          // The row stays marked and the others still go.
        }
      }
      setAgenda((current) => ({ ...current, jobs: [...current.jobs, ...created] }));
      setInput((current) => ({
        ...current,
        edits: Object.fromEntries(Object.entries(current.edits).map(([key, edit]) => [key, createdKeys.includes(key) ? { ...edit, isSelected: undefined } : edit])),
      }));
      setRun({ ...idleRun, status: "done", created, failedCount: selected.length - created.length });
    } finally {
      isBusy.current = false;
    }
  }

  async function undo() {
    if (isBusy.current || !canUndo) return;
    isBusy.current = true;
    try {
      setRun({ ...run, status: "undoing", done: 1, total: created.length });
      // A cleaner may have been chosen on another device since the last reading.
      const fresh = await readAgenda(JSON.parse(periodsKey)).catch(() => null);
      if (fresh) setAgenda({ key: periodsKey, ...fresh, hasError: false });
      const current = createdIn(fresh?.jobs ?? agenda.jobs);
      if (!fresh || !current.every(isWithoutCleaner)) {
        setRun({ ...idleRun, status: "done", created: current, undoFailed: true });
        return;
      }
      const kept = [];
      for (const [done, job] of current.entries()) {
        setRun({ ...run, status: "undoing", done: done + 1, total: current.length });
        try {
          await archiveJob(job.id, actorUid, { reason: "MISTAKE_OR_DUPLICATE" });
          setUndoneIds((current) => [...current, job.id]);
        } catch {
          kept.push(job);
        }
      }
      setRun(kept.length ? { ...idleRun, status: "done", created: kept, undoFailed: true } : { ...idleRun, status: "undone" });
    } finally {
      isBusy.current = false;
    }
  }

  return {
    text: input.text, setText, addText, rows, remainingCount, ignoredLines: parsed.ignoredLines, dateQuestion: parsed.dateQuestion, isCut: parsed.isCut,
    selectedCount: rows.filter((row) => row.isSelected).length,
    agendaStatus, isAgendaPartial: agendaStatus === "ready" && agenda.isPartial, retryAgenda,
    changeRow, chooseDateOrder: (dateOrder) => setInput((current) => ({ ...current, dateOrder })),
    run: { ...run, created }, isSlow, create, canUndo, undo, keepForReturn, backToList: () => setRun(idleRun),
    startOver: () => { setInput(emptyInput); setRun(idleRun); },
  };
}
