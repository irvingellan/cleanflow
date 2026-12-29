import { useEffect, useMemo, useRef, useState } from "react";
import { getClients } from "../clients/clientService.js";
import { optionalText } from "../properties/propertyForm.js";
import { useSlowAnswer } from "../schedule-paste/useSlowAnswer.js";
import { readPropertyList } from "./propertyListParser.js";
import { nameKey, newClientsOf, reviewProperties, toPropertyInput } from "./propertyListReview.js";

const emptyInput = { text: "", chosen: {}, edits: {}, ownerName: "" };
const idleRun = { status: "idle", done: 0, total: 0, properties: [], clients: [], failedCount: 0, undoFailed: false };

const titlesOf = (text) => JSON.stringify(readPropertyList(text).columns.map(({ title }) => title));
/** What she said about the columns counts while they are the same ones. */
const withText = (input, text) => ({ ...input, text, chosen: titlesOf(text) === titlesOf(input.text) ? input.chosen : {} });

/**
 * The pasted list, what it means, and adding the marked properties with their new clients.
 * The application keeps it, in memory only: adding goes on while the manager is on another screen (`isOpen` is false),
 * and the way back finds it, or the list that was not finished.
 */
export function usePastedProperties({ isOpen, properties, onSaveProperty, onSaveClient, onArchiveProperty, onArchiveClient }) {
  const [input, setInput] = useState(emptyInput);
  const [clients, setClients] = useState([]);
  const [clientsStatus, setClientsStatus] = useState("loading");
  const [attempt, setAttempt] = useState(0);
  const [run, setRun] = useState(idleRun);
  const [wasOpen, setWasOpen] = useState(isOpen);
  const isBusy = useRef(false);
  const isRunning = run.status === "creating" || run.status === "undoing";
  const isSlow = useSlowAnswer(isRunning, run.done);

  useEffect(() => {
    if (!isOpen) return undefined;
    let isCurrent = true;
    setClientsStatus("loading");
    getClients().then(
      (loaded) => { if (isCurrent) { setClients(loaded.filter((client) => !client.archivedAt)); setClientsStatus("ready"); } },
      () => { if (isCurrent) setClientsStatus("error"); },
    );
    return () => { isCurrent = false; };
  }, [isOpen, attempt]);

  const list = useMemo(() => readPropertyList(input.text, { chosen: input.chosen }), [input.text, input.chosen]);
  const rows = useMemo(() => reviewProperties({ rows: list.rows, properties, clients, edits: input.edits, ownerName: input.ownerName }),
    [list, properties, clients, input.edits, input.ownerName]);
  const remainingCount = rows.filter((row) => row.status !== "registered").length;
  const isFinished = run.status === "done" && remainingCount === 0;

  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    // She saw the result before she left: the next visit starts from what is missing.
    if (!isOpen && !isRunning) {
      if (isFinished) setInput(emptyInput);
      setRun(idleRun);
    }
  }

  function changeInput(change) {
    setInput(change);
    setRun(idleRun);
  }

  /** A second list goes below the first; after everything was added, it starts another one. */
  function addText(text) {
    changeInput((current) => (isFinished || !current.text.trim() ? { ...emptyInput, text } : withText(current, `${current.text.trimEnd()}\n${text}`)));
  }

  async function create() {
    const selected = rows.filter((row) => row.isSelected);
    if (isBusy.current || clientsStatus !== "ready" || !selected.length) return;
    isBusy.current = true;
    const contacts = new Map(newClientsOf(selected).map((client) => [client.key, client]));
    const saving = new Map();
    const added = { properties: [], clients: [] };

    /** The first property of a new client saves it. If that fails, its other properties do not try again. */
    function clientOf(row) {
      if (row.clientId) return { id: row.clientId, name: row.clientName };
      const key = nameKey(row.clientName);
      if (!saving.has(key)) {
        const { name, phone, email } = contacts.get(key);
        saving.set(key, onSaveClient({ name, phone: optionalText(phone), email: optionalText(email), active: true }).then((client) => {
          added.clients.push(client);
          return client;
        }));
      }
      return saving.get(key);
    }

    try {
      for (const [done, row] of selected.entries()) {
        setRun({ ...idleRun, status: "creating", done: done + 1, total: selected.length });
        try {
          added.properties.push(await onSaveProperty(toPropertyInput(row, await clientOf(row))));
        } catch {
          // The row stays marked and the others still go.
        }
      }
      setClients((current) => [...current, ...added.clients.filter(({ id }) => !current.some((client) => client.id === id))]);
      setRun({ ...idleRun, status: "done", ...added, failedCount: selected.length - added.properties.length });
    } finally {
      isBusy.current = false;
    }
  }

  async function undo() {
    if (isBusy.current || !run.properties.length) return;
    isBusy.current = true;
    const kept = [];
    const keptClients = [];
    try {
      for (const [done, property] of run.properties.entries()) {
        setRun({ ...run, status: "undoing", done: done + 1, total: run.properties.length });
        await onArchiveProperty(property).catch(() => kept.push(property));
      }
      for (const client of run.clients) {
        if (kept.some((property) => property.clientId === client.id)) keptClients.push(client);
        else await onArchiveClient(client).catch(() => keptClients.push(client));
      }
      setClients((current) => current.filter((client) => !run.clients.some(({ id }) => id === client.id) || keptClients.includes(client)));
      setRun(kept.length ? { ...idleRun, status: "done", properties: kept, clients: keptClients, undoFailed: true } : { ...idleRun, status: "undone", clients: keptClients });
    } finally {
      isBusy.current = false;
    }
  }

  return {
    text: input.text, ownerName: input.ownerName, columns: list.columns, ignoredLines: list.ignoredLines, isCut: list.isCut, rows, remainingCount,
    selected: rows.filter((row) => row.isSelected), clients, clientsStatus, retryClients: () => setAttempt((current) => current + 1),
    setText: (text) => changeInput((current) => withText(current, text)), addText,
    setOwnerName: (ownerName) => changeInput((current) => ({ ...current, ownerName })),
    chooseColumn: (index, role) => changeInput((current) => ({ ...current, chosen: { ...current.chosen, [index]: role } })),
    changeRow: (row, changes) => setInput((current) => ({ ...current, edits: { ...current.edits, [row.key]: { ...current.edits[row.key], ...changes } } })),
    run, isSlow, create, undo, backToList: () => setRun(idleRun),
    startOver: () => { setInput(emptyInput); setRun(idleRun); },
  };
}
