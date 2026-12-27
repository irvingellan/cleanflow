import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { PropertyForm } from "./PropertyForm.jsx";

vi.mock("../clients/clientService.js", () => ({ getActiveClients: vi.fn(async () => []) }));

it("leads to a pasted list, except when it started from a client", async () => {
  const onPasteList = vi.fn();
  const form = (props) => <TranslationProvider><PropertyForm onBack={vi.fn()} onSaved={vi.fn()} onPasteList={onPasteList} {...props} /></TranslationProvider>;
  const { rerender } = render(form());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Paste list" }));
  expect(onPasteList).toHaveBeenCalledOnce();
  rerender(form({ preselectedClient: { id: "client-1", name: "Harbor Rentals" } }));
  expect(screen.queryByRole("button", { name: "Paste list" })).not.toBeInTheDocument();
});
