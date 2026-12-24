// Pilot feedback 2026-11-04 — FB01 (access), FB02 (full schedule), FB04 (checklist situation).
// Fictitious data only.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessSection, CleanerHubApp } from "./CleanerHubApp.jsx";
import { addDaysToKey, localDateKey } from "./cleanerAgendaModel.js";
import { hubTranslate } from "./cleanerHubMessages.js";

const today = localDateKey(new Date());
const session = { status: "signed-in", uid: "u1", organizationId: "org", cleanerId: "ana", sessionId: "s1" };

function fakeService(extra = {}) {
  const handlers = {};
  const service = {
    subscribeCleanerSession: vi.fn((callback) => { callback(session); return () => {}; }),
    subscribeMembership: vi.fn((_scope, callback) => { callback({ state: "active", displayName: "Ana", preferredLanguage: "pt" }); return () => {}; }),
    subscribeAgenda: vi.fn((_scope, onAgenda) => { handlers.agenda = onAgenda; return () => {}; }),
    redeemAccessCode: vi.fn(async () => {}),
    signOutCleaner: vi.fn(async () => {}),
    openMyChecklist: vi.fn(async () => ({ state: "not-ready" })),
    respondToMyOffer: vi.fn(async () => ({ state: "answered" })),
    reconnectAgenda: vi.fn(async () => {}),
    ...extra,
  };
  return { service, handlers };
}

const job = (n, date, extra = {}) => ({ id: `ana__j${n}`, kind: "ASSIGNED", jobId: `j${n}`, cleanerId: "ana", jobStatus: "ASSIGNED", propertyName: `Example House ${n}`, scheduledDate: date, scheduledStart: "10:00", acknowledged: true, ...extra });
// Nine future Jobs over three months (more than the reported "7").
const firstOfNextMonth = (() => { const [y, m] = today.split("-").map(Number); return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`; })();
const plusMonth = (key) => { const [y, m] = key.split("-").map(Number); return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`; };
const m1 = firstOfNextMonth; const m2 = plusMonth(m1); const m3 = plusMonth(m2);
const nine = [
  job(1, addDaysToKey(m1, 2)), job(2, addDaysToKey(m1, 4)), job(3, addDaysToKey(m1, 9)), job(4, addDaysToKey(m1, 20)),
  job(5, addDaysToKey(m2, 1)), job(6, addDaysToKey(m2, 3)), job(7, addDaysToKey(m2, 15)),
  job(8, addDaysToKey(m3, 5)), job(9, addDaysToKey(m3, 6)),
];

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("cleanflow.cleanerHub.onboarded", "u1");
  window.localStorage.setItem("cleanflow.cleanerHub.language", "pt");
});

const jobIds = () => [...document.querySelectorAll("[data-job-id]")].map((element) => element.getAttribute("data-job-id"));

describe("FB02 — every future Job is reachable", () => {
  it("labels the count as a quantity and lists all nine, grouped by month", async () => {
    const { service, handlers } = fakeService();
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries: nine, fromCache: false }));
    const segment = screen.getByRole("button", { name: "Agendadas depois de hoje: 9 serviços" });
    await userEvent.click(segment);
    expect(jobIds()).toEqual(nine.map((entry) => entry.jobId));
    expect(document.querySelectorAll(".hb-month")).toHaveLength(3);
  });

  it("offers the view by month only while there is more than one month", async () => {
    const { service, handlers } = fakeService();
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries: nine, fromCache: false }));
    await userEvent.click(screen.getByRole("button", { name: /^Agendadas/ }));
    await userEvent.click(screen.getByRole("button", { name: "Por mês" }));
    act(() => handlers.agenda({ entries: nine.slice(0, 4), fromCache: false }));
    expect(screen.queryByRole("button", { name: "Por mês" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("month-nav")).not.toBeInTheDocument();
    expect(jobIds()).toEqual(nine.slice(0, 4).map((entry) => entry.jobId));
  });

  it("steps month by month without skipping or duplicating a Job", async () => {
    const { service, handlers } = fakeService();
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries: nine, fromCache: false }));
    await userEvent.click(screen.getByRole("button", { name: /^Agendadas/ }));
    await userEvent.click(screen.getByRole("button", { name: "Por mês" }));
    const previous = screen.getByRole("button", { name: "Mês anterior com serviços" });
    const next = screen.getByRole("button", { name: "Próximo mês com serviços" });
    expect(previous).toBeDisabled();
    const seen = [jobIds()];
    await userEvent.click(next); seen.push(jobIds());
    await userEvent.click(next); seen.push(jobIds());
    expect(next).toBeDisabled();
    expect(seen.map((ids) => ids.length)).toEqual([4, 3, 2]);
    expect(seen.flat()).toEqual(nine.map((entry) => entry.jobId));
    expect(screen.getByText("Mês 3 de 3 com serviços")).toBeInTheDocument();
  });

  it("never presents a not-confirmed list as complete", async () => {
    const { service, handlers } = fakeService();
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries: nine, fromCache: false }));
    act(() => handlers.agenda({ entries: nine, fromCache: true }));
    await userEvent.click(screen.getByRole("button", { name: /^Agendadas/ }));
    expect(screen.getByTestId("scheduled-summary")).toHaveTextContent("9 serviços confirmados depois de hoje. A agenda não está confirmada agora: pode faltar algum.");
  });
});

describe("FB04 — checklist situation from the server summary", () => {
  const entries = [
    job(1, today, { checklist: { status: "DRAFT", started: false } }),
    job(2, addDaysToKey(today, 1), { checklist: { status: "DRAFT", started: true } }),
    job(3, addDaysToKey(today, 2), { checklist: { status: "READY_FOR_REVIEW", started: true } }),
    job(4, addDaysToKey(today, 3)),
    job(5, addDaysToKey(today, 4), { checklist: { status: "NONE" } }),
  ];

  it("shows pending checklists without push and without calling them late", async () => {
    const { service, handlers } = fakeService();
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries, fromCache: false }));
    const notice = screen.getByTestId("checklist-pending");
    expect(notice).toHaveTextContent("2 checklists para preencher");
    expect(notice).toHaveTextContent("Example House 1");
    expect(notice).toHaveTextContent("Example House 2");
    expect(notice).not.toHaveTextContent("Example House 3");
    expect(notice).not.toHaveTextContent(/atrasad/i);
    expect(document.querySelector('[data-job-id="j1"] [data-checklist-state]')).toHaveTextContent("Checklist disponível");
    await userEvent.click(screen.getByRole("button", { name: /^Agendadas/ }));
    expect(document.querySelector('[data-job-id="j2"] [data-checklist-state]')).toHaveTextContent("Iniciado · falta enviar");
    expect(document.querySelector('[data-job-id="j3"] [data-checklist-state]')).toHaveTextContent("Enviado para revisão");
    expect(document.querySelector('[data-job-id="j4"] [data-checklist-state]')).toBeNull();
  });

  it.each([
    ["j1", "Começar checklist", "available"],
    ["j2", "Continuar e enviar", "started"],
    ["j4", "Abrir checklist", "unknown"],
    ["j5", "Abrir checklist", "none"],
  ])("Job %s offers %s through the existing server path", async (jobId, label, state) => {
    const { service, handlers } = fakeService();
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries, fromCache: false }));
    if (jobId !== "j1") await userEvent.click(screen.getByRole("button", { name: /^Agendadas/ }));
    await userEvent.click(document.querySelector(`[data-job-id="${jobId}"]`));
    expect(document.querySelector(".hb-checkcard").getAttribute("data-checklist-state")).toBe(state);
    await userEvent.click(screen.getByRole("button", { name: label }));
    expect(service.openMyChecklist).toHaveBeenCalledWith(jobId);
  });

  it("keeps first open retryable after a network error", async () => {
    const { service, handlers } = fakeService();
    service.openMyChecklist.mockRejectedValueOnce(new Error("offline"));
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries: [entries[4]], fromCache: false }));
    await userEvent.click(document.querySelector('[data-job-id="j5"]'));
    const open = screen.getByRole("button", { name: "Abrir checklist" });
    await userEvent.click(open);
    expect(screen.getByText("Não conseguimos abrir o checklist. Verifique a internet e tente de novo.")).toHaveAttribute("role", "status");
    await userEvent.click(open);
    expect(service.openMyChecklist).toHaveBeenCalledTimes(2);
    expect(screen.getByText("O checklist não está disponível para este serviço.")).toBeVisible();
  });

  it("a submitted checklist is not a pending task and has no fill-in action", async () => {
    const { service, handlers } = fakeService();
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries, fromCache: false }));
    await userEvent.click(screen.getByRole("button", { name: /^Agendadas/ }));
    await userEvent.click(document.querySelector('[data-job-id="j3"]'));
    const card = document.querySelector(".hb-checkcard");
    expect(card).toHaveTextContent("Você já enviou este checklist. Não há nada pendente.");
    expect(within(card).queryByRole("button")).toBeNull();
  });
});

describe("FB01 — access information and reduced repetition", () => {
  const assigned = [job(1, today)];

  it("without the server read, says where access still comes from and keeps status/acknowledgment collapsed", async () => {
    const { service, handlers } = fakeService();
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries: assigned, fromCache: false }));
    await userEvent.click(document.querySelector('[data-job-id="j1"]'));
    expect(document.querySelector(".hb-access").getAttribute("data-access-state")).toBe("unsupported");
    const record = document.querySelector("details.hb-record");
    expect(record.open).toBe(false);
    expect(record).toHaveTextContent("Ciência");
    expect(record).toHaveTextContent("Situação");
  });

  it("shows the access the manager shared, read from the server only when the cleaner opens her Job", async () => {
    const getMyJobAccess = vi.fn(async () => ({
      state: "available", address: "100 Example Lane, Demo City",
      items: [{ kind: "door", value: "FICTITIOUS-1234" }],
      houseInstructions: "Leave the towels folded.",
    }));
    const { service, handlers } = fakeService({ getMyJobAccess });
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries: assigned, fromCache: false }));
    expect(getMyJobAccess).not.toHaveBeenCalled();
    await userEvent.click(document.querySelector('[data-job-id="j1"]'));
    expect(getMyJobAccess).toHaveBeenCalledWith("j1");
    expect(await screen.findByText("100 Example Lane, Demo City")).toBeVisible();
    expect(screen.getByText("FICTITIOUS-1234")).toBeVisible();
    expect(document.querySelector(".hb-access")).toHaveAttribute("data-access-state", "available");
  });

  it("opens the shared address on the map and does not repeat the one already on the screen", async () => {
    const getMyJobAccess = vi.fn(async () => ({ state: "available", address: "100 Example Lane,  Demo City ", items: [{ kind: "door", value: "FICTITIOUS-1234" }] }));
    const { service, handlers } = fakeService({ getMyJobAccess });
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries: [job(1, today)], fromCache: false }));
    await userEvent.click(document.querySelector('[data-job-id="j1"]'));
    expect(await screen.findByRole("link", { name: /^100 Example Lane,\s+Demo City\s+Abrir no mapa$/ })).toBeVisible();

    act(() => handlers.agenda({ entries: [job(1, today, { address: "100 example lane, Demo City" })], fromCache: false }));
    expect(screen.getAllByRole("link", { name: /Abrir no mapa/ })).toHaveLength(1);
    expect(document.querySelector(".hb-access")).not.toHaveTextContent(/Example Lane/i);
    expect(document.querySelector(".hb-access")).toHaveTextContent("FICTITIOUS-1234");
  });

  it("does not request access data for a completed Job", async () => {
    const getMyJobAccess = vi.fn(async () => ({ state: "available", items: [] }));
    const { service, handlers } = fakeService({ getMyJobAccess });
    render(<CleanerHubApp hubOptions={{ service }} />);
    act(() => handlers.agenda({ entries: [job(1, today, { jobStatus: "COMPLETED" })], fromCache: false }));
    await userEvent.click(screen.getByRole("button", { name: /^Concluídas/ }));
    await userEvent.click(document.querySelector('[data-job-id="j1"]'));
    expect(getMyJobAccess).not.toHaveBeenCalled();
    expect(document.querySelector(".hb-access")).toHaveAttribute("data-access-state", "closed");
  });
});

describe("FB01 — disconnected access scaffold clears stale data", () => {
  const t = Object.assign((key, params) => hubTranslate("pt", key, params), { locale: "pt-BR" });
  const available = { state: "available", items: [{ kind: "door", value: "FICTITIOUS-ACCESS" }] };

  it("removes loaded values when the Job closes or the capability disappears", async () => {
    const loadJobAccess = vi.fn().mockResolvedValue(available);
    const hub = { session, loadJobAccess };
    const { rerender } = render(<AccessSection t={t} hub={hub} entry={job(1, today)} />);
    expect(await screen.findByText("FICTITIOUS-ACCESS")).toBeInTheDocument();
    rerender(<AccessSection t={t} hub={hub} entry={job(1, today, { jobStatus: "COMPLETED" })} />);
    expect(screen.queryByText("FICTITIOUS-ACCESS")).toBeNull();
    expect(document.querySelector(".hb-access")).toHaveAttribute("data-access-state", "closed");
    rerender(<AccessSection t={t} hub={{ session, loadJobAccess: null }} entry={job(1, today)} />);
    expect(screen.queryByText("FICTITIOUS-ACCESS")).toBeNull();
    expect(document.querySelector(".hb-access")).toHaveAttribute("data-access-state", "unsupported");
  });

  it.each(["job", "session"])("discards a pending response when its %s changes", async (change) => {
    let finishOld;
    const loadJobAccess = vi.fn().mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
      .mockResolvedValue({ state: "not-provided" });
    const hub = { session, loadJobAccess };
    const { rerender } = render(<AccessSection t={t} hub={hub} entry={job(1, today)} />);
    const nextHub = change === "session" ? { ...hub, session: { ...session, sessionId: "s2" } } : hub;
    rerender(<AccessSection t={t} hub={nextHub} entry={job(change === "job" ? 2 : 1, today)} />);
    await act(() => finishOld(available));
    expect(screen.queryByText("FICTITIOUS-ACCESS")).toBeNull();
    expect(document.querySelector(".hb-access")).toHaveAttribute("data-access-state", "not-provided");
  });

  it("ignores an access response received after the Job closes", async () => {
    let finish;
    const hub = { session, loadJobAccess: vi.fn(() => new Promise((resolve) => { finish = resolve; })) };
    const { rerender } = render(<AccessSection t={t} hub={hub} entry={job(1, today)} />);
    rerender(<AccessSection t={t} hub={hub} entry={job(1, today, { jobStatus: "COMPLETED" })} />);
    await act(() => finish(available));
    expect(screen.queryByText("FICTITIOUS-ACCESS")).toBeNull();
    expect(document.querySelector(".hb-access")).toHaveAttribute("data-access-state", "closed");
  });

  it("lazy-loads a captioned photo, opens it full screen, and clears it when the Job closes", async () => {
    const photoId = "a".repeat(32);
    const preview = { contentType: "image/jpeg", dataBase64: "/9j/2Q==" };
    const loadJobAccessPhoto = vi.fn().mockResolvedValue(preview);
    const loadJobAccess = vi.fn().mockResolvedValue({
      state: "available", items: [], photos: [{ id: photoId, caption: "Side gate" }],
    });
    let intersection;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback) { intersection = callback; }
      observe() {}
      disconnect() {}
    });
    try {
      const hub = { session, loadJobAccess, loadJobAccessPhoto };
      const { rerender } = render(<AccessSection t={t} hub={hub} entry={job(1, today)} />);
      expect(await screen.findByText("Side gate")).toBeVisible();
      expect(loadJobAccessPhoto).not.toHaveBeenCalled();
      // The caption can paint before the effect that creates the observer runs.
      await waitFor(() => expect(intersection).toBeTypeOf("function"));
      await act(() => intersection([{ isIntersecting: true }]));
      expect(loadJobAccessPhoto).toHaveBeenCalledExactlyOnceWith("j1", photoId);
      const thumbnail = await screen.findByRole("button", { name: "Side gate" });
      expect(within(thumbnail).getByRole("img")).toHaveAttribute("src", `data:image/jpeg;base64,${preview.dataBase64}`);
      await userEvent.click(thumbnail);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      rerender(<AccessSection t={t} hub={hub} entry={job(1, today, { jobStatus: "COMPLETED" })} />);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("img", { name: "Side gate" })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
