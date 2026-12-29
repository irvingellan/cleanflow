import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider, useTranslation } from "../../i18n/translations.js";
import { Dashboard } from "./Dashboard.jsx";

function today() {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function Harness(props) {
  const { translate } = useTranslation();
  return <Dashboard isLoading={false} hasError={false} translate={translate} onRefresh={() => {}}
    onShowJobs={() => {}} onShowJobsWithFilter={() => {}} {...props} />;
}

function renderHome(props) {
  window.localStorage.setItem("cleanflow-language", "pt");
  return render(<TranslationProvider><Harness {...props} /></TranslationProvider>);
}

const interestedJob = { id: "j1", propertyName: "Juniper Loft", scheduledDate: today(), scheduledStart: "13:00", operationalStatus: "OFFERED" };

describe("Operations home", () => {
  it("opens an interested-cleaner decision focused on the interest panel", () => {
    const onOpenJob = vi.fn();
    renderHome({
      onOpenJob,
      dashboardData: { counts: {}, attentionJobs: [interestedJob], offersByJob: { j1: [{ cleanerId: "c1", cleanerName: "Bia", status: "INTERESTED" }] } },
    });
    fireEvent.click(screen.getByRole("button", { name: /Juniper Loft.*Revisar interessadas/ }));
    expect(onOpenJob).toHaveBeenCalledWith(interestedJob, "interest");
  });

  it("lists only unread, openable checklist notices and opens them through the Inbox action", () => {
    const onOpenNotice = vi.fn();
    const notices = [
      { id: "n1", type: "CHECKLIST_READY_FOR_REVIEW", read: false, openable: true, serviceLabel: "Cedar Cottage", createdAtMs: Date.now() },
      { id: "n2", type: "CHECKLIST_READY_FOR_REVIEW", read: true, openable: true, serviceLabel: "Read Flat", createdAtMs: Date.now() },
      { id: "n3", type: "CHECKLIST_READY_FOR_REVIEW", read: false, openable: false, serviceLabel: "Gone Flat", createdAtMs: Date.now() },
      { id: "n4", type: "TODAY_07", read: false, openable: true, serviceLabel: null, createdAtMs: Date.now() },
    ];
    renderHome({ onOpenJob: vi.fn(), onOpenNotice, notices, dashboardData: { counts: {}, attentionJobs: [] } });
    expect(screen.getByRole("heading", { name: "Prontos para você revisar" })).toBeInTheDocument();
    expect(screen.queryByText("Read Flat")).toBeNull();
    expect(screen.queryByText("Gone Flat")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Cedar Cottage/ }));
    expect(onOpenNotice).toHaveBeenCalledWith(notices[0]);
  });

  it("keeps a review on the Home until the service is approved, even after it was opened", () => {
    const review = { type: "CHECKLIST_READY_FOR_REVIEW", openable: true, createdAtMs: Date.now() };
    renderHome({ onOpenJob: vi.fn(), dashboardData: { counts: {}, attentionJobs: [] }, notices: [
      { ...review, id: "n1", read: true, reviewPending: true, serviceLabel: "Opened Flat" },
      { ...review, id: "n2", read: false, reviewPending: false, serviceLabel: "Approved Flat" },
    ] });
    expect(screen.getByRole("button", { name: /Opened Flat/ })).toBeVisible();
    expect(screen.queryByText("Approved Flat")).toBeNull();
  });

  it("says how many reviews wait beyond the ones it shows, and leads to them", () => {
    const onShowInbox = vi.fn();
    const waiting = (count) => Array.from({ length: count }, (_item, index) => ({ id: `n${index}`, type: "CHECKLIST_READY_FOR_REVIEW",
      read: true, reviewPending: true, openable: true, serviceLabel: `Flat ${index + 1}`, createdAtMs: Date.now() }));
    const home = (count) => ({ onOpenJob: vi.fn(), onShowInbox, notices: waiting(count), dashboardData: { counts: {}, attentionJobs: [] } });

    const { unmount } = renderHome(home(6));
    expect(screen.getAllByRole("button", { name: /Flat \d/ })).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: /Mais 2 para revisar/ }));
    expect(onShowInbox).toHaveBeenCalledOnce();
    unmount();

    renderHome(home(4));
    expect(screen.queryByRole("button", { name: /para revisar/ })).toBeNull();
  });

  it("reminds her of a repetition that runs out of dates and opens its last service there", () => {
    const onOpenJob = vi.fn();
    const service = { id: "last", propertyName: "Willow House", repeat: { seriesId: "first", frequency: "WEEKLY", weekdays: [2], endsOn: today() } };
    renderHome({ onOpenJob, endingRepeats: [service], dashboardData: { counts: {}, attentionJobs: [] } });
    fireEvent.click(screen.getByRole("button", { name: /Willow House.*Toda terça-feira.*Criar mais datas/ }));
    expect(onOpenJob).toHaveBeenCalledWith(service, "repeat");
  });

  it("does not invent a review section when no notice is loaded", () => {
    renderHome({ onOpenJob: vi.fn(), notices: [], dashboardData: { counts: {}, attentionJobs: [] } });
    expect(screen.queryByRole("heading", { name: "Prontos para você revisar" })).toBeNull();
    expect(screen.getByText("Nenhum item precisa de atenção agora.")).toBeInTheDocument();
  });
});
