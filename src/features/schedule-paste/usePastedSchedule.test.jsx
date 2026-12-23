import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { houses } from "./scheduleFixtures.js";
import { forgetPastedResult, usePastedSchedule } from "./usePastedSchedule.js";

const service = vi.hoisted(() => ({ archiveJob: vi.fn(), createJob: vi.fn(), getServicePeriodJobs: vi.fn() }));
vi.mock("../jobs/jobService.js", () => service);

const text = "Beach House 28/12 10h\nLoft 2 29/12\nCasa Verde 30/12";
const agenda = (jobs = [], truncated = false) => ({ jobs, coverage: { truncated } });
const scheduled = (values) => ({ id: "existing", propertyId: "beach", scheduledDate: "2026-12-28", scheduledStart: "10:00", operationalStatus: "UNASSIGNED", ...values });
const statuses = (result) => result.current.rows.map((row) => row.status);

function start(options = {}) {
  return renderHook(() => usePastedSchedule({ properties: houses, actorUid: "manager-1", ...options }));
}

async function pasted(options) {
  const hook = start(options);
  act(() => hook.result.current.setText(text));
  await waitFor(() => expect(hook.result.current.agendaStatus).toBe("ready"));
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 22, 9) });
  vi.clearAllMocks();
  service.getServicePeriodJobs.mockResolvedValue(agenda());
  service.createJob.mockImplementation(async (job) => ({ ...job, id: `new-${job.propertyId}`, operationalStatus: "UNASSIGNED" }));
  service.archiveJob.mockResolvedValue({});
  return () => vi.useRealTimers();
});

describe("comparing with the schedule", () => {
  it("reads only the days in the text and nothing while the field is empty", async () => {
    const { result } = start();
    expect(result.current.agendaStatus).toBe("idle");
    expect(service.getServicePeriodJobs).not.toHaveBeenCalled();
    act(() => result.current.setText(text));
    expect(result.current.agendaStatus).toBe("loading");
    await waitFor(() => expect(result.current.agendaStatus).toBe("ready"));
    expect(service.getServicePeriodJobs).toHaveBeenCalledExactlyOnceWith({ start: "2026-12-27", end: "2026-12-31" }, expect.anything());
    expect(statuses(result)).toEqual(["ready", "ready", "ready"]);
  });

  it("recognizes what is already there", async () => {
    service.getServicePeriodJobs.mockResolvedValue(agenda([scheduled()]));
    const { result } = await pasted();
    expect(statuses(result)).toEqual(["scheduled", "ready", "ready"]);
    expect(result.current.selectedCount).toBe(2);
  });

  it("never calls a service new when the schedule could not be read", async () => {
    service.getServicePeriodJobs.mockRejectedValue(new Error("offline"));
    const { result } = start();
    act(() => result.current.setText(text));
    await waitFor(() => expect(result.current.agendaStatus).toBe("error"));
    await act(() => result.current.create());
    expect(service.createJob).not.toHaveBeenCalled();
    service.getServicePeriodJobs.mockResolvedValue(agenda());
    act(() => result.current.retryAgenda());
    await waitFor(() => expect(result.current.agendaStatus).toBe("ready"));
  });

  it("says when the schedule was too long to read completely", async () => {
    service.getServicePeriodJobs.mockResolvedValue(agenda([], true));
    expect((await pasted()).result.current.isAgendaPartial).toBe(true);
  });
});

describe("creating", () => {
  it("creates only the marked rows, one at a time, and shows them as scheduled", async () => {
    const { result } = await pasted();
    act(() => result.current.changeRow(result.current.rows[1], { isSelected: false }));
    await act(() => result.current.create());
    expect(service.createJob.mock.calls.map(([job]) => job.propertyId)).toEqual(["beach", "verde"]);
    expect(result.current.run).toMatchObject({ status: "done", failedCount: 0 });
    expect(result.current.run.created.map((job) => job.id)).toEqual(["new-beach", "new-verde"]);
    expect(statuses(result)).toEqual(["scheduled", "ready", "scheduled"]);
    expect(result.current.rows.map((row) => row.isSelected)).toEqual([false, false, false]);
  });

  it("stops when somebody scheduled the same service meanwhile", async () => {
    const { result } = await pasted();
    service.getServicePeriodJobs.mockResolvedValue(agenda([scheduled()]));
    await act(() => result.current.create());
    expect(service.createJob).not.toHaveBeenCalled();
    expect(result.current.run.status).toBe("changed");
    expect(statuses(result)).toEqual(["scheduled", "ready", "ready"]);
    await act(() => result.current.create());
    expect(service.createJob).toHaveBeenCalledTimes(2);
  });

  it("creates nothing when the last check fails", async () => {
    const { result } = await pasted();
    service.getServicePeriodJobs.mockRejectedValue(new Error("offline"));
    await act(() => result.current.create());
    expect(service.createJob).not.toHaveBeenCalled();
    expect(result.current.run.status).toBe("unchecked");
  });

  it("keeps a failed service marked and does not create the others again", async () => {
    service.createJob.mockImplementationOnce(async () => { throw new Error("denied"); });
    const { result } = await pasted();
    await act(() => result.current.create());
    expect(result.current.run).toMatchObject({ status: "done", failedCount: 1 });
    act(() => result.current.backToList());
    expect(result.current.rows.map((row) => row.isSelected)).toEqual([true, false, false]);
    service.getServicePeriodJobs.mockResolvedValue(agenda([scheduled({ id: "new-loft2", propertyId: "loft2", scheduledDate: "2026-12-29" }), scheduled({ id: "new-verde", propertyId: "verde", scheduledDate: "2026-12-30" })]));
    await act(() => result.current.create());
    expect(service.createJob.mock.calls.map(([job]) => job.propertyId)).toEqual(["beach", "loft2", "verde", "beach"]);
  });

  it("ignores a second tap while it is creating", async () => {
    const { result } = await pasted();
    await act(() => Promise.all([result.current.create(), result.current.create()]));
    expect(service.createJob).toHaveBeenCalledTimes(3);
  });
});

describe("undoing", () => {
  it("removes exactly what was created and leaves the list ready again", async () => {
    const { result } = await pasted();
    await act(() => result.current.create());
    await act(() => result.current.undo());
    expect(service.archiveJob.mock.calls).toEqual(["new-beach", "new-loft2", "new-verde"].map((id) => [id, "manager-1", { reason: "MISTAKE_OR_DUPLICATE" }]));
    expect(result.current.run.status).toBe("undone");
    expect(statuses(result)).toEqual(["ready", "ready", "ready"]);
  });

  it("undoes nothing when a cleaner was chosen meanwhile on another device", async () => {
    const { result } = await pasted();
    await act(() => result.current.create());
    const [beach, ...others] = result.current.run.created;
    service.getServicePeriodJobs.mockResolvedValue(agenda([{ ...beach, operationalStatus: "ASSIGNED" }, ...others]));
    await act(() => result.current.undo());
    expect(service.archiveJob).not.toHaveBeenCalled();
    expect(result.current.run).toMatchObject({ status: "done", undoFailed: true });
    expect(result.current.run.created.map((job) => job.operationalStatus)).toEqual(["ASSIGNED", "UNASSIGNED", "UNASSIGNED"]);
    expect(result.current.canUndo).toBe(false);
  });

  it("undoes nothing while the schedule cannot be read", async () => {
    const { result } = await pasted();
    await act(() => result.current.create());
    service.getServicePeriodJobs.mockRejectedValue(new Error("offline"));
    await act(() => result.current.undo());
    expect(service.archiveJob).not.toHaveBeenCalled();
    expect(result.current.run).toMatchObject({ status: "done", undoFailed: true });
    expect(result.current.run.created).toHaveLength(3);
  });

  it("keeps showing what could not be undone", async () => {
    const { result } = await pasted();
    await act(() => result.current.create());
    service.archiveJob.mockImplementationOnce(async () => { throw new Error("offline"); });
    await act(() => result.current.undo());
    expect(result.current.run).toMatchObject({ status: "done", undoFailed: true });
    expect(result.current.run.created.map((job) => job.id)).toEqual(["new-beach"]);
  });
});

describe("the text", () => {
  it("survives a visit to another screen, in memory only", () => {
    const draft = { current: null };
    const first = start({ draft });
    act(() => first.result.current.setText(text));
    first.unmount();
    expect(start({ draft }).result.current.text).toBe(text);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("Beach House");
  });

  it("still means the same days on the next day", async () => {
    const draft = { current: null };
    const first = start({ draft });
    act(() => first.result.current.setText("Beach House amanhã 10h\nLoft 2 hoje 15h"));
    first.unmount();
    vi.setSystemTime(new Date(2026, 11, 23, 8));
    const { result } = start({ draft });
    await waitFor(() => expect(result.current.agendaStatus).toBe("ready"));
    expect(result.current.rows.map((row) => row.date)).toEqual(["2026-12-23", "2026-12-22"]);
    expect(result.current.rows[1].notes).toContain("past");
  });

  it("asks which day it is when messages from two days are together", async () => {
    const draft = { current: null };
    const first = start({ draft });
    act(() => first.result.current.setText("Beach House amanhã 10h"));
    first.unmount();
    vi.setSystemTime(new Date(2026, 11, 23, 8));
    const { result } = start({ draft });
    act(() => result.current.addText("Casa Verde amanhã 9h\nLoft 2 28/12 10h"));
    await waitFor(() => expect(result.current.agendaStatus).toBe("ready"));
    expect(statuses(result)).toEqual(["question", "question", "ready"]);
    expect(result.current.rows[1].dateChoices).toEqual(["2026-12-23", "2026-12-24"]);
    act(() => result.current.changeRow(result.current.rows[1], { date: "2026-12-24" }));
    expect(result.current.rows.map((row) => row.date)).toEqual([null, "2026-12-24", "2026-12-28"]);
    act(() => result.current.startOver());
    act(() => result.current.setText("Casa Verde amanhã 9h"));
    expect(result.current.rows.map((row) => row.date)).toEqual(["2026-12-24"]);
  });

  it("looks at the list again when the day changed on an open screen", async () => {
    const { result } = start();
    act(() => result.current.setText("Beach House hoje 18h"));
    await waitFor(() => expect(statuses(result)).toEqual(["ready"]));
    vi.setSystemTime(new Date(2026, 11, 23, 8));
    await act(() => result.current.create());
    expect(service.createJob).not.toHaveBeenCalled();
    expect(result.current.run.status).toBe("changed");
    expect(result.current.rows[0].isSelected).toBe(false);
  });

  it("is forgotten once everything in it was created, and kept while something is missing", async () => {
    const draft = { current: null };
    const { result } = await pasted({ draft });
    act(() => result.current.changeRow(result.current.rows[2], { isSelected: false }));
    await act(() => result.current.create());
    expect(result.current.remainingCount).toBe(1);
    expect(draft.current.input.text).toBe(text);
    act(() => result.current.backToList());
    act(() => result.current.changeRow(result.current.rows[2], { isSelected: true }));
    service.getServicePeriodJobs.mockResolvedValue(agenda([scheduled(), scheduled({ id: "new-loft2", propertyId: "loft2", scheduledDate: "2026-12-29" })]));
    await act(() => result.current.create());
    await act(() => result.current.create());
    expect(result.current.remainingCount).toBe(0);
    expect(draft.current.input.text).toBe("");
    await act(() => result.current.undo());
    expect(draft.current.input.text).toBe(text);
  });

  it("shows the created services again after she opened one, with what changed there", async () => {
    const draft = { current: null };
    const first = await pasted({ draft });
    await act(() => first.result.current.create());
    act(() => first.result.current.keepForReturn());
    first.unmount();

    const created = first.result.current.run.created;
    service.getServicePeriodJobs.mockResolvedValue(agenda([{ ...created[0], operationalStatus: "OFFERED" }, created[1], created[2]]));
    const second = start({ draft });
    expect(second.result.current).toMatchObject({ run: { status: "done" }, remainingCount: 0, canUndo: false });
    await waitFor(() => expect(second.result.current.agendaStatus).toBe("ready"));
    expect(second.result.current.run.created.map((job) => [job.id, job.operationalStatus])).toEqual([["new-beach", "OFFERED"], ["new-loft2", "UNASSIGNED"], ["new-verde", "UNASSIGNED"]]);
    // Undoing deletes, so it is over once a cleaner may have heard about one of them.
    expect(second.result.current.canUndo).toBe(false);
    second.unmount();
    expect(start({ draft }).result.current).toMatchObject({ text: "", run: { status: "idle" } });
  });

  it("starts clean when she opens the screen again instead of coming back", async () => {
    const draft = { current: null };
    const first = await pasted({ draft });
    await act(() => first.result.current.create());
    act(() => first.result.current.keepForReturn());
    first.unmount();
    forgetPastedResult(draft);
    expect(start({ draft }).result.current).toMatchObject({ text: "", run: { status: "idle", created: [] } });
    forgetPastedResult({ current: null });
  });

  it("leaves out a created service she deleted meanwhile", async () => {
    const draft = { current: null };
    const first = await pasted({ draft });
    await act(() => first.result.current.create());
    act(() => first.result.current.keepForReturn());
    first.unmount();
    const [beach, loft, verde] = first.result.current.run.created;
    service.getServicePeriodJobs.mockResolvedValue(agenda([beach, loft, { ...verde, archivedAt: "now" }]));
    const { result } = start({ draft });
    await waitFor(() => expect(result.current.run.created.map((job) => job.id)).toEqual(["new-beach", "new-loft2"]));
    expect(result.current.remainingCount).toBe(1);
  });

  it("can still be undone after she only looked at a created service", async () => {
    const draft = { current: null };
    const first = await pasted({ draft });
    await act(() => first.result.current.create());
    expect(first.result.current.canUndo).toBe(true);
    act(() => first.result.current.keepForReturn());
    first.unmount();
    service.getServicePeriodJobs.mockResolvedValue(agenda(first.result.current.run.created));
    const { result } = start({ draft });
    await waitFor(() => expect(result.current.canUndo).toBe(true));
    await act(() => result.current.undo());
    expect(service.archiveJob).toHaveBeenCalledTimes(3);
    expect(result.current.run.status).toBe("undone");
  });

  it("grows with a second paste and starts again after everything was created", async () => {
    const { result } = start();
    act(() => result.current.addText("Beach House 28/12 10h\n"));
    act(() => result.current.addText("Loft 2 29/12"));
    expect(result.current.text).toBe("Beach House 28/12 10h\nLoft 2 29/12");
    await waitFor(() => expect(result.current.agendaStatus).toBe("ready"));
    await act(() => result.current.create());
    act(() => result.current.addText("Casa Verde 30/12"));
    expect(result.current.text).toBe("Casa Verde 30/12");
    expect(result.current.run.status).toBe("idle");
  });

  it("leaves archived and inactive houses out", () => {
    const { result } = start({ properties: houses.map((house) => (house.id === "beach" ? { ...house, active: false } : house)) });
    act(() => result.current.setText(text));
    expect(result.current.rows[0].status).toBe("question");
  });

  it("forgets everything when it is cleared", () => {
    const { result } = start();
    act(() => result.current.setText("Loft 28/12"));
    act(() => result.current.changeRow(result.current.rows[0], { propertyId: "loft2" }));
    expect(result.current.rows[0].property.id).toBe("loft2");
    act(() => result.current.startOver());
    act(() => result.current.setText("Loft 28/12"));
    expect(result.current.rows[0].status).toBe("question");
  });
});
