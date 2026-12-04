import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { CleanerDirectory } from "./CleanerDirectory.jsx";

function renderDirectory(cleaners = [{ id: "ana", name: "Ana" }, { id: "beatriz", name: "Beatríz Silva" }, { id: "joao", name: "João Costa" }], language = "en", activity = null) {
  window.localStorage.setItem("cleanflow-language", language);
  return render(
    <TranslationProvider>
      <CleanerDirectory
        cleaners={cleaners}
        isLoading={false}
        hasError={false}
        onSelect={vi.fn()}
        onCreate={vi.fn()}
        activity={activity}
      />
    </TranslationProvider>,
  );
}

describe("CleanerDirectory name search", () => {
  it("matches cleaner names without case or diacritic sensitivity", async () => {
    const user = userEvent.setup();
    renderDirectory();

    await user.type(screen.getByRole("searchbox", { name: "Search cleaners by name" }), "BEATRIZ");

    expect(screen.getByRole("button", { name: "View Beatríz Silva" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "View Ana" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "View João Costa" })).not.toBeInTheDocument();
  });

  it("shows a localized empty-search state without replacing the directory empty state", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDirectory();

    await user.type(screen.getByRole("searchbox", { name: "Search cleaners by name" }), "nobody");
    expect(screen.getByText("No cleaners match this search.")).toBeVisible();

    rerender(
      <TranslationProvider>
        <CleanerDirectory cleaners={[]} isLoading={false} hasError={false} onSelect={vi.fn()} onCreate={vi.fn()} />
      </TranslationProvider>,
    );
    expect(screen.getByText("No cleaners found.")).toBeVisible();
  });

  it.each([
    ["pt", "Buscar cleaners por nome", "Nenhuma cleaner corresponde a esta busca."],
    ["es", "Buscar cleaners por nombre", "Ninguna cleaner coincide con esta búsqueda."],
  ])("localizes search and no-match copy in %s", async (language, searchLabel, noMatch) => {
    const user = userEvent.setup();
    renderDirectory(undefined, language);

    const search = screen.getByRole("searchbox", { name: searchLabel });
    await user.type(search, "missing");
    expect(screen.getByText(noMatch)).toBeVisible();
  });
});

describe("CleanerDirectory row details", () => {
  it("shows the next service, this week's count and current time off", () => {
    const byCleaner = new Map([
      ["ana", { weekCount: 2, next: { scheduledDate: "2026-12-05", scheduledStart: "09:00", propertyName: "House 1" }, off: null }],
      ["joao", { weekCount: 0, next: null, off: { startDate: "2026-12-01", endDate: "2026-12-08", startTime: "", endTime: "" } }],
    ]);
    renderDirectory(undefined, "en", { today: "2026-12-04", byCleaner });

    const ana = screen.getByRole("button", { name: "View Ana" });
    expect(ana).toHaveTextContent("Next: Tomorrow · 9:00 AM · House 1");
    expect(ana).toHaveTextContent("2 services this week");
    const joao = screen.getByRole("button", { name: "View João Costa" });
    expect(joao).toHaveTextContent("Nothing scheduled in the next 2 weeks");
    expect(joao).toHaveTextContent("Off until Dec 8");
  });

  it("shows nothing extra when the activity could not be read, and Inactive only for inactive cleaners", () => {
    renderDirectory([{ id: "ana", name: "Ana", active: true, preferredLanguage: "pt" }, { id: "rita", name: "Rita", active: false }], "en", null);

    const ana = screen.getByRole("button", { name: "View Ana" });
    expect(ana).not.toHaveTextContent(/services this week|Nothing scheduled|Active/);
    expect(ana).toHaveTextContent("PT");
    expect(screen.getByRole("button", { name: "View Rita" })).toHaveTextContent("Inactive");
  });
});
