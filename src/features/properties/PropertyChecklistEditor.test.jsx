import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { PropertyChecklistEditor } from "./PropertyChecklistEditor.jsx";
import { PropertyCleanerAccess } from "./PropertyCleanerAccess.jsx";

beforeEach(() => localStorage.setItem("cleanflow-language", "en"));
const renderIn = (node) => render(<TranslationProvider>{node}</TranslationProvider>);

describe("FB07 property checklist editor", () => {
  it("explains when supplies apply", () => {
    renderIn(<PropertyChecklistEditor property={{ id: "p" }} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit checklist" }));
    expect(screen.getByText("Only guest turnovers ask about supplies.")).toBeInTheDocument();
  });

  it.each([
    ["en", [{ id: "bed-stains", hidden: true }], /^\d+ items · 1 change to the standard checklist$/],
    ["pt", [{ id: "bed-stains", hidden: true }, { id: "bed-remake", label: "Refazer" }], /^\d+ itens · 2 alterações no checklist padrão$/],
    ["es", [], /^\d+ ítems · igual al checklist estándar$/],
  ])("sums up how the house differs from the standard checklist (%s)", (language, itemOverrides, summary) => {
    localStorage.setItem("cleanflow-language", language);
    renderIn(<PropertyChecklistEditor property={{ id: "p", checklistSettings: { itemOverrides } }} onSave={vi.fn()} />);
    expect(screen.getByText(summary)).toBeVisible();
  });

  it("renames, removes, makes optional, adds items and photos, previews, and saves a template", async () => {
    const onSave = vi.fn(async () => {});
    renderIn(<PropertyChecklistEditor property={{ id: "p", checklistSettings: {} }} onSave={onSave} />);
    expect(screen.getByText(/^\d+ items · same as the standard checklist$/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit checklist" }));
    expect(screen.getByText(/To update a job whose checklist has not been started, create a new cleaner link/)).toBeVisible();
    fireEvent.click(screen.getByText("Bedrooms & linens"));
    const bedrooms = screen.getByRole("group", { name: "Bedrooms & linens" });
    const [first] = within(bedrooms).getAllByRole("textbox", { name: "Item text" });
    fireEvent.change(first, { target: { value: "Trocar toda a roupa de cama" } });
    fireEvent.click(within(bedrooms).getAllByRole("button", { name: "Remove" })[1]);
    fireEvent.click(within(bedrooms).getAllByRole("checkbox", { name: /^Optional:/ })[2]);
    fireEvent.click(within(bedrooms).getByRole("button", { name: "Add item" }));
    const added = within(bedrooms).getAllByRole("textbox", { name: "Item text" }).at(-1);
    fireEvent.change(added, { target: { value: "Travesseiros extras" } });
    fireEvent.click(screen.getByRole("button", { name: "Add photo" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Photo to take" }), { target: { value: "Embaixo das camas" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview as the cleaner" }));
    const preview = screen.getByTestId("checklist-preview");
    expect(preview).toHaveTextContent("Trocar toda a roupa de cama");
    expect(preview).toHaveTextContent("Travesseiros extras");
    expect(preview).toHaveTextContent("Embaixo das camas");
    fireEvent.click(screen.getByRole("button", { name: "Save checklist" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const settings = onSave.mock.calls[0][0];
    expect(settings.itemOverrides).toEqual(expect.arrayContaining([
      { id: "bed-remake", label: "Trocar toda a roupa de cama" }, { id: "bed-stains", hidden: true },
      { id: "bed-towels", canBeNotApplicable: true },
    ]));
    expect(settings.additionalChecklistItems).toEqual([expect.objectContaining({ sectionId: "bedrooms", label: "Travesseiros extras" })]);
    expect(settings.requiredPhotoTypes).toEqual([expect.objectContaining({ label: "Embaixo das camas" })]);
  });

  it("keeps the required photo item and never saves when the manager cancels", () => {
    const onSave = vi.fn();
    renderIn(<PropertyChecklistEditor property={{ id: "p", checklistSettings: {} }} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit checklist" }));
    expect(screen.getByText("Required photo item: you can change its text.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("FB01 shared access", () => {
  it("is off by default, pre-fills from internal notes only on request, and saves the switch", async () => {
    const onSave = vi.fn(async () => {});
    renderIn(<PropertyCleanerAccess property={{ id: "p", keyCodeInfo: "internal-1234", accessInstructions: "internal-note" }} onSave={onSave} />);
    expect(screen.getByText(/Off: cleaners don't see access details/)).toBeVisible();
    expect(screen.queryByText("internal-1234")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit access" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy from internal notes" }));
    expect(screen.getByRole("textbox", { name: "Entry / door code" })).toHaveValue("internal-1234");
    fireEvent.click(screen.getByRole("switch", { name: /Show to the assigned cleaner/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save access" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ shared: true, door: "internal-1234", note: "internal-note" })));
  });

  it("says when it is on but the cleaner still can't see how to get in, and fills the form in one tap", async () => {
    const onSave = vi.fn(async () => {});
    const { rerender } = renderIn(<PropertyCleanerAccess property={{ id: "p", keyCodeInfo: "internal-1234", cleanerAccess: { shared: true } }} onSave={onSave} />);
    expect(screen.getByText("On, but nothing is filled in: the cleaner still can't see how to get in.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Copy from internal notes" }));
    expect(screen.getByRole("textbox", { name: "Entry / door code" })).toHaveValue("internal-1234");
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save access" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ shared: true, door: "internal-1234" })));
    rerender(<TranslationProvider><PropertyCleanerAccess property={{ id: "p", cleanerAccess: { shared: true, door: "example" } }} onSave={onSave} /></TranslationProvider>);
    await waitFor(() => expect(screen.getByText(/On: the cleaner assigned to a job here/)).toBeVisible());
  });
});
