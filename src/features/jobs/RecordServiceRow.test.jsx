import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { RecordServiceRow } from "./RecordServiceRow.jsx";

const today = "2026-12-24";
const job = {
  id: "job", scheduledDate: "2026-12-29", scheduledStart: "09:00", operationalStatus: "ASSIGNED", clientPrice: 180, cleanerPayout: 110,
};

function show(props) {
  const onOpen = vi.fn();
  const view = render(
    <TranslationProvider><RecordServiceRow job={job} today={today} onOpen={onOpen} {...props} /></TranslationProvider>,
  );
  return { ...view, onOpen };
}

describe("RecordServiceRow", () => {
  beforeEach(() => window.localStorage.setItem("cleanflow-language", "en"));

  it("opens the service from anywhere on the card and shows only what its page chose", () => {
    const { container, onOpen } = show({ who: ["Sample House", "Ana Souza"], amount: 110, amountLabel: "Cleaner pay" });
    const card = screen.getByRole("button", { name: /Tue, Dec 29 · 9:00\sAM.*Assigned.*Sample House · Ana Souza.*Cleaner pay: \$110\.00/ });
    expect(container).not.toHaveTextContent("180");
    expect(container.querySelector(".status-badge")).toHaveAttribute("data-stage", "ASSIGNED");
    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalledWith(job);
  });

  it.each([
    ["en", "2026-12-24", "Today · 9:00 AM"],
    ["pt", "2026-12-25", "Amanhã · 9:00"],
    ["pt", "2026-12-29", "Ter., 29 de dez. · 9:00"],
    ["es", "2027-01-05", "Mar, 5 ene · 9:00"],
    ["pt", "2025-12-29", "29 de dez. de 2025 · 9:00"],
  ])("reads the day the way people say it (%s, %s)", (language, scheduledDate, expected) => {
    window.localStorage.setItem("cleanflow-language", language);
    const { container } = show({ job: { ...job, scheduledDate } });
    expect(container.querySelector("strong").textContent.replace(/\s/g, " ")).toContain(expected);
  });

  it("never breaks a time in two lines", () => {
    const { container } = show();
    expect(container.querySelector("strong").textContent).toMatch(/ · 9:00\u00a0AM$/);
  });

  it("leaves out the status every service of the list has, and keeps the one that stands out", () => {
    const { container, rerender } = show({ job: { ...job, operationalStatus: "COMPLETED" }, usualStatus: "COMPLETED" });
    expect(container.querySelector(".status-badge")).toBeNull();
    rerender(
      <TranslationProvider><RecordServiceRow job={job} today={today} usualStatus="COMPLETED" onOpen={vi.fn()} /></TranslationProvider>,
    );
    expect(container.querySelector(".status-badge")).toHaveTextContent("Assigned");
  });

  it("says nothing about money without an amount, and keeps zero", () => {
    const { container, rerender } = show({ amount: null, amountLabel: "Cleaner pay" });
    expect(container).not.toHaveTextContent("Cleaner pay");
    rerender(
      <TranslationProvider><RecordServiceRow job={job} today={today} amount={0} amountLabel="Cleaner pay" onOpen={vi.fn()} /></TranslationProvider>,
    );
    expect(container).toHaveTextContent("Cleaner pay: $0.00");
  });
});
