import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider, useTranslation } from "../../i18n/translations.js";
import { Dashboard } from "./Dashboard.jsx";

function Harness(props) {
  const { translate } = useTranslation();
  return <Dashboard isLoading={false} hasError={false} translate={translate} onRefresh={() => {}}
    onShowJobs={() => {}} onShowJobsWithFilter={() => {}} {...props} />;
}

function renderHome(firstSteps, onFirstStep = () => {}) {
  window.localStorage.setItem("cleanflow-language", "en");
  return render(<TranslationProvider>
    <Harness dashboardData={{ counts: {}, attentionJobs: [], firstSteps }} onFirstStep={onFirstStep} />
  </TranslationProvider>);
}

const steps = () => within(screen.getByRole("list", { name: "Set up your company" })).getAllByRole("listitem");

describe("Home of a company without any job", () => {
  afterEach(() => window.localStorage.clear());

  it("shows where to start instead of empty panels", () => {
    const onFirstStep = vi.fn();
    renderHome({ client: false, property: false, cleaner: false }, onFirstStep);
    expect(steps()).toHaveLength(4);
    expect(screen.queryByRole("heading", { name: "Needs attention" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Add your first client/ }));
    expect(onFirstStep).toHaveBeenCalledExactlyOnceWith("client");
  });

  it("only opens a step that can be finished: a property needs a client, a job needs a property", () => {
    renderHome({ client: false, property: false, cleaner: false });
    expect(screen.getByRole("button", { name: /Add a cleaner/ })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Add the property/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Create the first job/ })).toBeNull();
    expect(steps()[1]).toHaveTextContent("After the client");
    expect(steps()[3]).toHaveTextContent("After the property");
  });

  it("marks what is done and points to the next step", () => {
    renderHome({ client: true, property: true, cleaner: false });
    expect(steps()[0]).toHaveTextContent("Done");
    expect(steps()[1]).toHaveTextContent("Done");
    expect(steps()[2]).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("button", { name: /Create the first job/ })).toBeEnabled();
  });

  it("leaves the Home of a working company as it was", () => {
    renderHome(null);
    expect(screen.queryByRole("list", { name: "Set up your company" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Needs attention" })).toBeInTheDocument();
  });
});
