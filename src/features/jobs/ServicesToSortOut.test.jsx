import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { ServicesToSortOut } from "./ServicesToSortOut.jsx";

const row = (id, changes = {}) => ({ id, place: `Example House ${id}`, detail: "Dec 14, 2026", missing: ["Hours to approve"], ...changes });
const mount = (props) => render(<TranslationProvider><ServicesToSortOut title="2 jobs to sort out" onOpen={vi.fn()} {...props} /></TranslationProvider>);

beforeEach(() => window.localStorage.setItem("cleanflow-language", "en"));

it("says what each service still needs, and the whole row opens it", () => {
  const onOpen = vi.fn();
  mount({ rows: [row("A"), row("B", { missing: ["Client price is missing.", "Cleaner pay is missing."], known: ["Client price · $110.00"] })], onOpen, hint: "Not in the total above." });
  const region = screen.getByRole("region", { name: "2 jobs to sort out" });
  expect(region).toHaveTextContent("Not in the total above.");
  const [first, second] = within(region).getAllByRole("listitem");
  expect(first).toHaveTextContent("Example House A");
  expect(first).toHaveTextContent("Dec 14, 2026");
  expect(first).toHaveTextContent("Hours to approve");
  expect(second).toHaveTextContent("Client price is missing.");
  expect(second).toHaveTextContent("Cleaner pay is missing.");
  expect(second).toHaveTextContent("Client price · $110.00");
  fireEvent.click(within(second).getByRole("button"));
  expect(onOpen).toHaveBeenCalledExactlyOnceWith("B");
});

it("renders nothing when nothing is missing", () => {
  const { container } = mount({ rows: [] });
  expect(container).toBeEmptyDOMElement();
});

it("starts with three rows and shows the others on request", () => {
  mount({ rows: ["A", "B", "C", "D", "E"].map((id) => row(id)) });
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "Show all 5" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  expect(screen.queryByRole("button", { name: "Show all 5" })).not.toBeInTheDocument();
});

it("names the action when asked, waits while a service opens and says when it could not", () => {
  mount({ rows: [row("A"), row("B")], openLabel: "Open job", openingId: "A", openingLabel: "Opening…", failedId: "B", failedLabel: "Could not open this service." });
  const [first, second] = screen.getAllByRole("listitem");
  expect(within(first).getByRole("button", { name: /^Open job · Example House A · Dec 14, 2026 · Hours to approve/ })).toBeDisabled();
  expect(first).toHaveTextContent("Opening…");
  expect(within(second).getByRole("button")).toBeEnabled();
  expect(within(second).getByRole("alert")).toHaveTextContent("Could not open this service.");
  expect(within(first).queryByRole("alert")).not.toBeInTheDocument();
});
