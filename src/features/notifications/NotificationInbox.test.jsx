import { act, render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NotificationInbox, NotificationInboxBadge, useNotificationInbox } from "./NotificationInbox.jsx";

const items = [
  { id: "a", type: "NEW_OFFER", read: false, createdAtMs: 1793816400000, openable: true, serviceLabel: "Synthetic Flat" },
  { id: "b", type: "CANCELLED", read: true, createdAtMs: 1793816300000, openable: false, serviceLabel: null },
];

function Example({ sessionKey = "session-a", service, onOpen }) {
  const inbox = useNotificationInbox({ role: "CLEANER", sessionKey, service });
  return <>
    <button type="button">Inbox <NotificationInboxBadge inbox={inbox} language="pt" className="badge" /></button>
    <NotificationInbox inbox={inbox} language="pt" onOpen={onOpen} />
  </>;
}

describe("Notification Inbox", () => {
  it("coalesces refreshes during the first page load and shows the new item", async () => {
    let finishFirst;
    let finishNext;
    const service = { list: vi.fn()
      .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishNext = resolve; })) };
    const { result } = renderHook(() => useNotificationInbox({ role: "CLEANER", sessionKey: "test", service }));
    act(() => {
      for (let n = 0; n < 5; n++) void result.current.refresh();
    });
    expect(service.list).toHaveBeenCalledOnce();
    await act(() => finishFirst({ items: [items[1]], unreadCount: 0 }));
    expect(service.list).toHaveBeenCalledTimes(2);
    await act(() => finishNext({ items, unreadCount: 1 }));
    expect(result.current.items).toEqual(items);
    expect(service.list).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["UNASSIGNED", "Serviço retirado da sua agenda"],
    ["CANCELLED", "Serviço cancelado"],
  ])("identifies the closed %s service from its notice without offering to open it", async (type, title) => {
    const removedService = { propertyName: "Synthetic Studio", scheduledDate: "2027-02-15", scheduledStart: "14:45" };
    const service = { list: vi.fn().mockResolvedValue({
      items: [{ id: "removed", type, read: false, openable: false, removedService }], unreadCount: 1,
    }) };
    render(<Example service={service} onOpen={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: title })).toBeVisible();
    const notice = screen.getByRole("listitem");
    expect(notice).toHaveTextContent("Synthetic Studio");
    expect(notice).toHaveTextContent(/15.*(?:02|fev)/i);
    expect(notice).toHaveTextContent("14:45");
    expect(within(notice).getByText(/^Data do serviço: .*15.*14:45/)).toBeVisible();
    expect(notice).not.toHaveTextContent("Este item não está mais disponível.");
    expect(within(notice).queryByRole("button", { name: "Abrir" })).not.toBeInTheDocument();
  });

  it("says how many services one notice speaks for", async () => {
    const removedService = { propertyName: "Synthetic Studio", scheduledDate: "2027-02-15", scheduledStart: "14:45" };
    const service = { list: vi.fn().mockResolvedValue({ unreadCount: 2, items: [
      { id: "taken", type: "ASSIGNED", read: false, openable: true, serviceLabel: "Synthetic Flat", serviceCount: 7 },
      { id: "removed", type: "CANCELLED", read: false, openable: false, removedService, serviceCount: 6 },
      { id: "single", type: "ASSIGNED", read: true, openable: true, serviceLabel: "Synthetic House" },
    ] }) };
    render(<Example service={service} onOpen={vi.fn()} />);
    const [taken, removed, single] = await screen.findAllByRole("listitem");
    expect(within(taken).getByRole("heading", { name: "7 serviços confirmados" })).toBeVisible();
    expect(taken).toHaveTextContent("Synthetic Flat");
    expect(taken).toHaveTextContent("Todos já estão na sua agenda.");
    expect(within(removed).getByRole("heading", { name: "6 serviços cancelados" })).toBeVisible();
    expect(within(removed).getByText(/^A partir de .*15.*14:45/)).toBeVisible();
    expect(within(single).getByRole("heading", { name: "Serviço confirmado" })).toBeVisible();
    expect(single).not.toHaveTextContent("Todos já estão");
  });

  it("sends her to the schedule when the first of several services is no longer hers", async () => {
    const service = { list: vi.fn().mockResolvedValue({ unreadCount: 0, items: [
      { id: "taken", type: "ASSIGNED", read: true, openable: false, serviceLabel: null, serviceCount: 7 },
    ] }) };
    render(<Example service={service} onOpen={vi.fn()} />);
    const notice = await screen.findByRole("listitem");
    expect(within(notice).getByRole("heading", { name: "7 serviços confirmados" })).toBeVisible();
    expect(notice).toHaveTextContent("A sua agenda mostra os que continuam.");
    expect(notice).not.toHaveTextContent("Todos já estão");
    expect(notice).not.toHaveTextContent("Este item não está mais disponível.");
  });

  it("stops asking for a review approved on this device before the server is asked again", async () => {
    const reviews = ["a", "b"].map((id) => ({ ...items[0], id, type: "CHECKLIST_READY_FOR_REVIEW", reviewPending: true }));
    const service = { list: vi.fn().mockResolvedValue({ items: reviews, unreadCount: 2 }) };
    const { result } = renderHook(() => useNotificationInbox({ role: "MANAGER", sessionKey: "test", service }));
    await act(async () => {});
    act(() => result.current.settleReview("a"));
    expect(result.current.items.map(({ reviewPending }) => reviewPending)).toEqual([false, true]);
    expect(service.list).toHaveBeenCalledOnce();
  });

  it("filters reads and refreshes its counter only after marking through the server", async () => {
    const service = {
      list: vi.fn().mockResolvedValueOnce({ items, unreadCount: 1, hasOlder: true })
        .mockResolvedValue({ items: [{ ...items[0], read: true }, items[1]], unreadCount: 0, hasOlder: true }),
      mark: vi.fn().mockResolvedValue({ state: "read" }),
    };
    render(<Example service={service} onOpen={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "Nova oferta" })).toBeInTheDocument();
    expect(screen.queryByText(/avisos anteriores por carregar/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Lidos" }));
    expect(screen.queryByText("Synthetic Flat")).not.toBeInTheDocument();
    expect(screen.getByText("Este item não está mais disponível.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ver oferta" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Não lidos" }));
    expect(screen.getByRole("status")).toHaveTextContent("1+ não lidos");
    expect(screen.getByRole("button", { name: "Inbox 1+ não lidos" })).toHaveTextContent("1+");
    await userEvent.click(screen.getByRole("button", { name: "Marcar como lido" }));
    expect(service.mark).toHaveBeenCalledExactlyOnceWith("CLEANER", "a");
    expect(await screen.findByRole("status")).toHaveTextContent("Nenhum aviso novo");
    expect(screen.getByText("Nenhum aviso neste filtro.")).toBeInTheDocument();
  });

  it("opens only the current destination returned by the authorized action", async () => {
    const service = {
      list: vi.fn().mockResolvedValue({ items, unreadCount: 1 }),
      open: vi.fn()
        .mockResolvedValueOnce({ state: "unavailable", destination: null })
        .mockResolvedValueOnce({ state: "opened", destination: { kind: "OFFER", jobId: "fresh-job" } }),
    };
    const onOpen = vi.fn(() => true);
    render(<Example service={service} onOpen={onOpen} />);
    await userEvent.click(await screen.findByRole("button", { name: "Ver oferta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Este item não está mais disponível.");
    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.queryByText("Synthetic Flat")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Atualizar avisos" }));
    await userEvent.click(await screen.findByRole("button", { name: "Ver oferta" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({ kind: "OFFER", jobId: "fresh-job" });
  });

  it("loads older authorized pages once, deduplicates rows and rereads the first page on refresh", async () => {
    const latest = { ...items[0], id: "latest" };
    const older = { ...items[0], id: "older", serviceLabel: "Synthetic Older Flat" };
    const service = {
      list: vi.fn()
        .mockResolvedValueOnce({ items: [latest], unreadCount: 1, hasOlder: true, nextCursor: "cursor-1" })
        .mockResolvedValueOnce({ items: [latest, older], unreadCount: 2, hasOlder: false, nextCursor: null })
        .mockResolvedValueOnce({ items: [], unreadCount: 0, hasOlder: false, nextCursor: null }),
    };
    render(<Example service={service} />);
    await userEvent.click(await screen.findByRole("button", { name: "Carregar avisos anteriores" }));
    expect(await screen.findByText("Synthetic Older Flat")).toBeInTheDocument();
    expect(screen.getAllByText("Synthetic Flat")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("2 não lidos");
    expect(service.list.mock.calls).toEqual([
      ["CLEANER", { pageSize: 25 }], ["CLEANER", { pageSize: 25, cursor: "cursor-1" }],
    ]);

    await userEvent.click(screen.getByRole("button", { name: "Atualizar avisos" }));
    expect(await screen.findByText("Nenhum aviso neste filtro.")).toBeInTheDocument();
    expect(screen.queryByText("Synthetic Older Flat")).not.toBeInTheDocument();
    expect(service.list).toHaveBeenLastCalledWith("CLEANER", { pageSize: 25 });
  });

  it("opens a checklist notice on the checklist and reports where the manager was", async () => {
    const item = { ...items[0], type: "CHECKLIST_READY_FOR_REVIEW" };
    const onOpen = vi.fn(() => true);
    const onPosition = vi.fn();
    const inbox = { state: "ready", items: [item], loadedUnreadCount: 1, refresh: vi.fn(),
      open: vi.fn().mockResolvedValue({ state: "opened", destination: { kind: "JOB", jobId: "fresh-job" } }) };
    render(<NotificationInbox inbox={inbox} language="en" onOpen={onOpen} onPosition={onPosition} />);
    await userEvent.click(screen.getByRole("button", { name: "Unread" }));
    await userEvent.click(screen.getByRole("button", { name: "Review checklist" }));
    expect(onPosition).toHaveBeenCalledExactlyOnceWith({ scrollY: 0, filter: "unread" });
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({ kind: "JOB", jobId: "fresh-job" }, { initialFocus: "checklist" });
  });

  it.each([
    ["still waiting", true, "Review checklist", true],
    ["already approved", false, "View checklist", false],
    ["from a server that does not tell", undefined, "Review checklist", true],
  ])("asks for a review only while it is due: %s", (_case, reviewPending, label, isMain) => {
    const item = { ...items[0], type: "CHECKLIST_READY_FOR_REVIEW", reviewPending };
    render(<NotificationInbox inbox={{ state: "ready", items: [item], loadedUnreadCount: 1, refresh: vi.fn() }} language="en" onOpen={vi.fn()} />);
    expect(screen.getByRole("button", { name: label }).classList.contains("button--primary")).toBe(isMain);
  });

  it("labels only the notices still to be read", () => {
    const list = [{ ...items[0], id: "new", read: false }, { ...items[0], id: "seen", read: true }];
    render(<NotificationInbox inbox={{ state: "ready", items: list, loadedUnreadCount: 1, refresh: vi.fn() }} language="en" onOpen={vi.fn()} />);
    const [fresh, seen] = screen.getAllByRole("listitem");
    expect(within(fresh).getByText("Unread")).toBeVisible();
    expect(within(seen).queryByText("Read")).not.toBeInTheDocument();
  });

  it("comes back to the same filter and place, with a one-time notice", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const onRestored = vi.fn();
    const inbox = { state: "ready", items: [{ ...items[0], read: true }], loadedUnreadCount: 0, refresh: vi.fn() };
    render(<NotificationInbox inbox={inbox} language="en" onOpen={vi.fn()} onRestored={onRestored}
      restore={{ scrollY: 640, filter: "read", notice: "inbox.checklistApproved" }} />);
    expect(screen.getByRole("button", { name: "Read" })).toHaveAttribute("aria-pressed", "true");
    expect(scrollTo).toHaveBeenCalledWith({ top: 640, behavior: "auto" });
    expect(screen.getByText("Checklist approved and job completed.")).toBeInTheDocument();
    expect(onRestored).toHaveBeenCalled();
    scrollTo.mockRestore();
  });

  it("forwards M01 focus separately from the freshly authorized destination", async () => {
    const item = { ...items[0], type: "CLEANER_INTERESTED" };
    const onOpen = vi.fn(() => true);
    const inbox = { state: "ready", items: [item], loadedUnreadCount: 1, refresh: vi.fn(),
      open: vi.fn().mockResolvedValue({ state: "opened", destination: { kind: "JOB", jobId: "fresh-job" } }) };
    render(<NotificationInbox inbox={inbox} language="en" onOpen={onOpen} />);
    await userEvent.click(screen.getByRole("button", { name: "Review interested cleaners" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({ kind: "JOB", jobId: "fresh-job" }, { initialFocus: "interest" });
  });

  it("an unavailable M01 target does not navigate or forward its focus hint", async () => {
    const onOpen = vi.fn();
    const inbox = { state: "ready", items: [{ ...items[0], type: "CLEANER_INTERESTED" }], loadedUnreadCount: 1, refresh: vi.fn(),
      open: vi.fn().mockResolvedValue({ state: "unavailable", destination: null }) };
    render(<NotificationInbox inbox={inbox} language="en" onOpen={onOpen} />);
    await userEvent.click(screen.getByRole("button", { name: "Review interested cleaners" }));
    expect(onOpen).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("This item is no longer available.");
  });

  it("renders each manager assignment and batch completion with the authorized service", async () => {
    const current = {
      ...items[0],
      type: "AUTO_ASSIGNMENT_CONFIRMED",
      automaticOffer: { cleanerLabel: "Example Cleaner", scheduledDate: "2026-11-16", scheduledStart: "10:30" },
    };
    const closed = { ...current, id: "filled", type: "AUTO_OFFER_BATCH_FILLED",
      automaticOffer: { scheduledDate: "2026-11-16" } };
    const onOpen = vi.fn(() => true);
    const inbox = { state: "ready", items: [current, closed], loadedUnreadCount: 2, refresh: vi.fn(),
      open: vi.fn().mockResolvedValue({ state: "opened", destination: { kind: "JOB", jobId: "current" } }) };
    const { rerender } = render(<NotificationInbox inbox={inbox} language="pt" onOpen={onOpen} />);
    const confirmation = screen.getByRole("heading", { name: "Atribuição automática confirmada" }).closest("li");
    const filled = screen.getByRole("heading", { name: "Todas as vagas preenchidas" }).closest("li");
    expect(within(confirmation).getByText("Example Cleaner ficou com o serviço.")).toBeInTheDocument();
    expect(within(confirmation).getByText(/10:30/)).toBeInTheDocument();
    expect(within(filled).queryByText(/Example Cleaner/)).not.toBeInTheDocument();
    await userEvent.click(within(filled).getByRole("button", { name: "Ver serviço" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith({ kind: "JOB", jobId: "current" });
    rerender(<NotificationInbox inbox={inbox} language="en" onOpen={onOpen} />);
    expect(screen.getByText(/10:30\sAM/)).toBeVisible();
  });

  it("tells the manager who confirmed using a WhatsApp link", () => {
    const confirmed = { ...items[0], type: "ASSIGNMENT_CONFIRMED", openable: true,
      linkConfirmation: { confirmationChannel: "WHATSAPP_LINK", cleanerLabel: "Example Cleaner" } };
    const hidden = { ...confirmed, id: "hidden", openable: false, linkConfirmation: {
      confirmationChannel: "WHATSAPP_LINK", cleanerLabel: "Hidden label",
    } };
    const inbox = { state: "ready", items: [confirmed, hidden], refresh: vi.fn() };
    render(<NotificationInbox inbox={inbox} language="pt" />);
    expect(screen.getByText("Example Cleaner confirmou pelo link do WhatsApp.")).toBeVisible();
    expect(screen.queryByText(/Hidden label/)).not.toBeInTheDocument();
  });

  it("sends only the cleaner's notification id and schedule revision and waits for the decision", async () => {
    const notice = { ...items[0], type: "RESCHEDULED", reschedule: {
      state: "PENDING", scheduleRevision: 4, previousScheduledDate: "2026-11-15", previousScheduledStart: "08:15", scheduledDate: "2026-11-16", scheduledStart: "10:30",
    } };
    let resolveDecision;
    const service = {
      list: vi.fn().mockResolvedValue({ items: [notice], unreadCount: 1 }),
      respondToReschedule: vi.fn(() => new Promise(resolve => { resolveDecision = resolve; })),
    };
    render(<Example service={service} />);
    await userEvent.click(await screen.findByRole("button", { name: "Não posso" }));
    expect(screen.getByText("Antes")).toBeVisible();
    expect(screen.getByText(/8:15/)).toBeVisible();
    expect(screen.getByText("Agora")).toBeVisible();
    expect(screen.getByText("Você será retirada deste serviço.")).toBeVisible();
    expect(service.respondToReschedule).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Recusar e sair" }));
    expect(service.respondToReschedule).toHaveBeenCalledExactlyOnceWith("CLEANER", "a", {
      scheduleRevision: 4, decision: "DECLINED",
    });
    expect(screen.queryByText(/você informou/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recusar e sair" })).toBeDisabled();
    await act(() => resolveDecision({ state: "DECLINED", scheduleRevision: 4 }));
    expect(await screen.findByText("Você informou que não pode na nova data.")).toHaveFocus();
    expect(screen.queryByText(/10:30|Synthetic Flat/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ver serviço" })).not.toBeInTheDocument();
  });

  it("refreshes the Inbox on a stale decision before offering the newer schedule", async () => {
    const notice = { ...items[0], type: "RESCHEDULED", reschedule: {
      state: "PENDING", scheduleRevision: 4, scheduledDate: "2026-11-16", scheduledStart: "10:30",
    } };
    const updated = { ...notice, id: "current", reschedule: { ...notice.reschedule, scheduleRevision: 5, scheduledStart: "12:00" } };
    const service = {
      list: vi.fn().mockResolvedValueOnce({ items: [notice], unreadCount: 1 })
        .mockResolvedValue({ items: [updated], unreadCount: 1 }),
      respondToReschedule: vi.fn().mockRejectedValue({ details: { reason: "stale-schedule" } }),
    };
    render(<Example service={service} />);
    await userEvent.click(await screen.findByRole("button", { name: "Posso" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("O horário mudou de novo.");
    expect(await screen.findByText(/12:00/)).toBeInTheDocument();
    expect(screen.queryByText(/10:30/)).not.toBeInTheDocument();
  });

  it("shows no badge while nothing loaded is unread, then counts an older unread notification once it loads", async () => {
    const service = {
      list: vi.fn()
        .mockResolvedValueOnce({ items: [items[1]], unreadCount: 0, hasOlder: true, nextCursor: "older" })
        .mockResolvedValueOnce({ items: [items[0]], unreadCount: 1, hasOlder: false, nextCursor: null }),
    };
    render(<Example service={service} />);
    expect(await screen.findByText("Nenhum aviso novo")).toHaveAttribute("role", "status");
    // No permanent "0+" badge just because older notifications exist.
    expect(screen.getByRole("button", { name: "Inbox" })).toBeInTheDocument();
    expect(screen.queryByText("0+")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Carregar avisos anteriores" }));
    const fullBadge = await screen.findByRole("button", { name: "Inbox 1 não lido" });
    expect(within(fullBadge).getByText("1")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/^1 não lido$/);
  });

  it("drops the old account and ignores its late list response on session replacement", async () => {
    let resolveOld;
    const old = new Promise((resolve) => { resolveOld = resolve; });
    const service = {
      list: vi.fn().mockReturnValueOnce(old)
        .mockResolvedValue({ items: [], unreadCount: 0 }),
    };
    const onOpen = vi.fn();
    const { rerender } = render(<Example service={service} onOpen={onOpen} />);
    rerender(<Example sessionKey="session-b" service={service} onOpen={onOpen} />);
    expect(await screen.findByText("Nenhum aviso neste filtro.")).toBeInTheDocument();
    await act(() => resolveOld({ items, unreadCount: 1 }));
    expect(screen.queryByText("Synthetic Flat")).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Avisos" })).getByRole("status")).toHaveTextContent("Nenhum aviso novo");
  });
});

it("names a reminder about an unanswered offer and opens the offer", () => {
  render(<NotificationInbox inbox={{ state: "ready", items: [{ ...items[0], type: "OFFER_REMINDER" }], refresh: vi.fn(), loadedUnreadCount: 1 }} language="pt" onOpen={vi.fn()} />);
  expect(screen.getByText("Oferta esperando a sua resposta")).toBeVisible();
  expect(screen.getByRole("button", { name: /Ver oferta/ })).toBeVisible();
});

it("names pay notices", () => {
  const notices = ["PAY_QUESTION", "PAY_ACCEPTED", "PAY_DECLINED"].map((type, id) => ({
    ...items[0], id: String(id), type, automaticOffer: { cleanerLabel: "Example" },
  }));
  render(<NotificationInbox inbox={{ state: "ready", items: notices, refresh: vi.fn(), loadedUnreadCount: 1 }} language="en" onOpen={vi.fn()} />);
  for (const title of ["Question about your pay", "New pay accepted", "New pay not accepted"]) expect(screen.getByText(title)).toBeTruthy();
});

it.each([["pt", "Serviço amanhã", "Lembrete de amanhã", "Ana, Bia e mais 1"], ["en", "Job tomorrow", "Tomorrow's reminder", "Ana, Bia, and 1 more"]])("renders visit notices in %s", (language, visit, summary, names) => {
  const notices = [{ ...items[0], type: "VISIT_TOMORROW" }, { ...items[1], type: "CLEANERS_REMINDED", reached: 1, notReached: 3, names: ["Ana", "Bia"] }];
  render(<NotificationInbox inbox={{ state: "ready", items: notices, refresh: vi.fn(), loadedUnreadCount: 1 }} language={language} onOpen={vi.fn()} />);
  expect(screen.getByText(visit)).toBeTruthy();
  expect(screen.getByText(summary)).toBeTruthy();
  expect(screen.getByText(new RegExp(names))).toBeTruthy();
});
