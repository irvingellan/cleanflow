import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { ClientDirectory } from "./ClientDirectory.jsx";

it("shows a client's state only when it is not the usual one", () => {
  render(
    <TranslationProvider>
      <ClientDirectory
        clients={[{ id: "a", name: "Example Rentals", active: true }, { id: "b", name: "Sample Stays", active: false }]}
        isLoading={false}
        error=""
        onCreate={vi.fn()}
        onSelect={vi.fn()}
      />
    </TranslationProvider>,
  );

  expect(screen.getByRole("button", { name: /Example Rentals/ })).not.toHaveTextContent("Active");
  expect(screen.getByRole("button", { name: /Sample Stays/ })).toHaveTextContent("Inactive");
});
