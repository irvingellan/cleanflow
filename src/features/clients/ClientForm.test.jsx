import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { ClientForm } from "./ClientForm.jsx";

describe("ClientForm edit mode", () => {
  it("edits Client contact fields and keeps blanks absent", async () => {
    const onSaved = vi.fn().mockResolvedValue({});
    render(
      <TranslationProvider>
        <ClientForm client={{ id: "client-1", name: "Original Client", phone: "555-0100", active: true }} onBack={vi.fn()} onSaved={onSaved} />
      </TranslationProvider>,
    );

    expect(screen.queryByLabelText("Active")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Client name"), { target: { value: "Updated Client" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "client@example.com" } });
    fireEvent.change(screen.getByLabelText("WhatsApp"), { target: { value: "+15551234567" } });
    fireEvent.change(screen.getByLabelText("Preferred communication"), { target: { value: "WHATSAPP" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Send reports after cleaning." } });
    fireEvent.click(screen.getByRole("button", { name: "Save client" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({
      name: "Updated Client",
      email: "client@example.com",
      phone: "555-0100",
      whatsapp: "+15551234567",
      preferredCommunicationChannel: "WHATSAPP",
      notes: "Send reports after cleaning.",
    }));
    expect(screen.getByRole("status")).toHaveTextContent("Client updated.");
  });

  it("keeps the confirmation after the app replaces the saved Client, until the next change", async () => {
    // The app swaps in a new Client object as part of saving.
    function App() {
      const [client, setClient] = useState({ id: "client-1", name: "Original Client" });
      return <>
        <ClientForm client={client} onBack={vi.fn()} onSaved={async (values) => {
          await new Promise((resolve) => setTimeout(resolve));
          setClient((current) => ({ ...current, ...values }));
        }} />
        <button type="button" onClick={() => setClient({ id: "client-2", name: "Other Client" })}>Open another</button>
      </>;
    }
    render(<TranslationProvider><App /></TranslationProvider>);
    const save = async (name) => {
      fireEvent.change(screen.getByLabelText("Client name"), { target: { value: name } });
      fireEvent.click(screen.getByRole("button", { name: "Save client" }));
      // Saving takes time, so React applies the new record and the confirmation together.
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    };

    await save("Updated Client");
    expect(screen.getByRole("status")).toHaveTextContent("Client updated.");
    expect(screen.getByLabelText("Client name")).toHaveValue("Updated Client");
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Not saved yet" } });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    await save("Saved again");
    expect(screen.getByRole("status")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Open another" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Client name")).toHaveValue("Other Client");
  });
});
