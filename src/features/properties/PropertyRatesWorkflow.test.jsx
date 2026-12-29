import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationProvider } from "../../i18n/translations.js";
import { getActiveClients } from "../clients/clientService.js";
import { getPropertyJobHistory } from "../jobs/jobService.js";
import { PropertyDetail } from "./PropertyDetail.jsx";
import { PropertyEditForm, PropertyForm } from "./PropertyForm.jsx";

vi.mock("../clients/clientService.js", () => ({ getActiveClients: vi.fn() }));
vi.mock("../jobs/jobService.js", () => ({ getPropertyJobHistory: vi.fn() }));
const client = { id: "client", name: "Example Client" };
const property = { id: "property", name: "Example Property", clientId: client.id };
const configured = {
  client: { mode: "HOURLY", amountCents: 4510 },
  cleaner: { mode: "FIXED", amountCents: 3900, byCleanerCount: { 2: 2600 } },
};
const show = (element) => render(<TranslationProvider>{element}</TranslationProvider>);
const change = (input, value) => fireEvent.change(input, { target: { value } });
const edit = () => fireEvent.click(screen.getByRole("button", { name: "Edit prices · Deep cleaning" }));
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save property" }));

describe("Property service rate workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem("cleanflow-language", "en");
    getActiveClients.mockResolvedValue([client]);
    getPropertyJobHistory.mockResolvedValue({ upcomingJobs: [], recentJobs: [] });
  });

  it("creates hourly and fixed rates with a per-person override and rejects fractional cents", async () => {
    const onSaved = vi.fn();
    show(<PropertyForm preselectedClient={client} onSaved={onSaved} />);
    change(screen.getByLabelText("Property or address name"), property.name);
    edit();
    const clientInputs = within(screen.getByRole("group", { name: "Client price" }));
    const cleanerInputs = within(screen.getByRole("group", { name: "Cleaner pay" }));
    change(clientInputs.getByLabelText("Pricing"), "HOURLY");
    change(clientInputs.getByLabelText("Hourly client rate"), "45.101");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Deep cleaning");
    expect(onSaved).not.toHaveBeenCalled();
    change(clientInputs.getByLabelText("Hourly client rate"), "45.10");
    change(cleanerInputs.getByLabelText("Total cleaner pay for the house, split across the team"), "39");
    fireEvent.click(cleanerInputs.getByText("Override pay by team size"));
    change(cleanerInputs.getByLabelText("Amount per cleaner"), "26");
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({
      serviceRates: { DEEP_CLEANING: configured },
    })));
  });

  it("asks about a fixed house price that equals the hourly rate", () => {
    show(<PropertyForm preselectedClient={client} onSaved={vi.fn()} />);
    edit();
    const cleanerInputs = within(screen.getByRole("group", { name: "Cleaner pay" }));
    change(cleanerInputs.getByLabelText("Total cleaner pay for the house, split across the team"), "25");
    fireEvent.click(cleanerInputs.getByRole("button", { name: "Change to hourly" }));
    expect(cleanerInputs.getByLabelText("Hourly rate per cleaner")).toHaveValue("25");
    expect(cleanerInputs.getByLabelText("Pricing")).toHaveValue("HOURLY");
  });

  it("moves a default price typed as an hourly rate to the hourly row in one tap", async () => {
    const onSaved = vi.fn();
    show(<PropertyEditForm property={{ ...property, defaultClientPrice: 45, defaultCleanerPrice: 25 }} onSaved={onSaved} />);
    expect(screen.getByText(/\$45\.00 is usually the hourly rate\./)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Change to hourly" }));
    const row = screen.getByRole("row", { name: /^Standard \(guest turnover\)/ });
    expect(row).toHaveTextContent("$45.00 per hour");
    expect(row).toHaveTextContent("$25.00 per hour");
    expect(within(row).getByRole("button", { name: /^Edit prices/ })).toHaveFocus();
    expect(screen.queryByText(/is usually the hourly rate/)).toBeNull();
    expect(screen.getByLabelText("Default client price")).toHaveValue(null);
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({
      serviceRates: { STANDARD: { client: { mode: "HOURLY", amountCents: 4500 }, cleaner: { mode: "HOURLY", amountCents: 2500 } } },
      changedRateTypes: ["STANDARD"], defaultClientPrice: undefined, defaultCleanerPrice: undefined,
    })));
  });

  it("offers the same tap on a new house, and says nothing once the turnover has its own price", () => {
    const { unmount } = show(<PropertyForm preselectedClient={client} onSaved={vi.fn()} />);
    expect(screen.queryByText(/is usually the hourly rate/)).toBeNull();
    change(screen.getByLabelText("Default client price"), "45");
    expect(screen.getByRole("button", { name: "Change to hourly" })).toBeVisible();
    unmount();
    show(<PropertyEditForm onSaved={vi.fn()} property={{
      ...property, defaultClientPrice: 45, serviceRates: { STANDARD: { client: { mode: "FIXED", amountCents: 22500 } } },
    }} />);
    expect(screen.queryByText(/is usually the hourly rate/)).toBeNull();
  });

  it("clears a configured service row independently and keeps explicit zero on another", async () => {
    const onSaved = vi.fn();
    const other = { client: { mode: "FIXED", amountCents: 0 } };
    show(<PropertyEditForm property={{ ...property, serviceRates: { STANDARD: other, DEEP_CLEANING: configured } }} onSaved={onSaved} />);
    edit();
    const clientInputs = within(screen.getByRole("group", { name: "Client price" }));
    const cleanerInputs = within(screen.getByRole("group", { name: "Cleaner pay" }));
    change(clientInputs.getByLabelText("Hourly client rate"), "");
    change(cleanerInputs.getByLabelText("Total cleaner pay for the house, split across the team"), "");
    fireEvent.click(cleanerInputs.getByText("Override pay by team size"));
    change(cleanerInputs.getByLabelText("Amount per cleaner"), "");
    save();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({
      serviceRates: { STANDARD: other }, changedRateTypes: ["DEEP_CLEANING"],
    })));
  });

  it.each([
    ["en", "Edit prices · Deep cleaning", "Cleaner pay", "Total cleaner pay for the house, split across the team", "Pricing",
      "Hourly rate per cleaner", "Override pay by team size", "Amount per cleaner", "Hourly rate per cleaner for this team size", /for the house/, /per hour per cleaner/],
    ["pt", "Editar preços · Limpeza pesada", "Pagamento das cleaners", "Pagamento total da casa, dividido entre as cleaners", "Tipo de valor",
      "Valor por hora de cada cleaner", "Definir pagamento específico por tamanho da equipe", "Valor por cleaner", "Valor por hora de cada cleaner nesta equipe", /pela casa/, /por hora por cleaner/],
    ["es", "Editar precios · Limpieza profunda", "Pago a las cleaners", "Pago total de la casa, repartido entre las cleaners", "Modalidad",
      "Tarifa por hora de cada cleaner", "Definir un pago específico por tamaño del equipo", "Importe por cleaner", "Tarifa por hora de cada cleaner de este equipo", /por la casa/, /por hora por cleaner/],
  ])("distinguishes the house total, each team member's override and individual hourly pay in %s",
    async (language, open, legend, house, mode, hourly, team, person, teamHour, houseSummary, hourSummary) => {
      window.localStorage.setItem("cleanflow-language", language);
      show(<PropertyEditForm property={{ ...property, serviceRates: { DEEP_CLEANING: configured } }} onSaved={vi.fn()} />);
      const table = within(screen.getByRole("table"));
      expect(table.getByText(houseSummary)).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: open }));
      const cleaner = within(screen.getByRole("group", { name: legend }));
      expect(cleaner.getByLabelText(house)).toHaveValue("39");
      fireEvent.click(cleaner.getByText(team));
      expect(cleaner.getByLabelText(person)).toHaveValue("26");
      change(cleaner.getByLabelText(mode), "HOURLY");
      expect(cleaner.getByLabelText(hourly)).toHaveValue("25"); // standard hourly prefill
      expect(cleaner.getByLabelText(teamHour)).toHaveValue("26");
      expect(table.getByText(hourSummary)).toBeVisible();
    },
  );

  it("retains an empty rate table during client loading and on a client read error", async () => {
    let rejectClients;
    getActiveClients.mockReturnValueOnce(new Promise((_, reject) => { rejectClients = reject; }));
    show(<PropertyForm onSaved={vi.fn()} />);
    expect(screen.getByText("Loading clients…")).toBeVisible();
    expect(within(screen.getByRole("table")).getAllByText("Not set")).toHaveLength(10);
    rejectClients(new Error("offline"));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByRole("table", { name: "Prices by service type" })).toBeVisible();
  });

  it("shows rates and team amounts while history is loading and after its error", async () => {
    let rejectHistory;
    getPropertyJobHistory.mockReturnValueOnce(new Promise((_, reject) => { rejectHistory = reject; }));
    show(<PropertyDetail property={{ ...property, defaultClientPrice: 195, serviceRates: { DEEP_CLEANING: configured } }} />);
    const table = within(screen.getByRole("table", { name: "Prices by service type" }));
    expect(table.getByText("$195.00")).toBeVisible();
    expect(table.getByText("$45.10 per hour")).toBeVisible();
    expect(table.getByText("$39.00 for the house")).toBeVisible();
    expect(table.getByText("Team of 2: $26.00 each")).toBeVisible();
    expect(table.getAllByText("Not set")).toHaveLength(1); // the standard service has a client price and no cleaner pay
    rejectHistory(new Error("offline"));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(table.getByText("$45.10 per hour")).toBeVisible();
  });

  it.each([
    ["en", "Prices by service type", "No price set: Airbnb touch-up, Move-out / move-in, Post-construction."],
    ["pt", "Preços por tipo de serviço", "Sem preço definido: Airbnb touch-up (retoque), Mudança (move-out / move-in), Pós-obra."],
    ["es", "Precios por tipo de servicio", "Sin precio definido: Airbnb touch-up (retoque), Mudanza (entrada / salida), Limpieza posobra."],
  ])("lists only the types with a price on the property page and names the others in one line (%s)", async (language, title, others) => {
    window.localStorage.setItem("cleanflow-language", language);
    show(<PropertyDetail property={{ ...property, defaultClientPrice: 195, serviceRates: { DEEP_CLEANING: configured } }} />);
    const rates = await screen.findByRole("region", { name: title });
    expect(within(rates).getAllByRole("row")).toHaveLength(3); // the heading, standard and deep cleaning
    expect(within(rates).getByText(others)).toBeVisible();
  });

  it("says in one line that a house has no price yet", async () => {
    show(<PropertyDetail property={property} />);
    const rates = await screen.findByRole("region", { name: "Prices by service type" });
    expect(within(rates).queryByRole("table")).not.toBeInTheDocument();
    expect(rates).toHaveTextContent("This property has no prices yet.");
  });

  it("shows each price once, and the one that applies when the standard service has its own", async () => {
    show(<PropertyDetail property={{
      ...property, defaultClientPrice: 195, defaultCleanerPrice: 90, serviceRates: { STANDARD: { client: { mode: "FIXED", amountCents: 23000 } } },
    }} />);
    const rates = await screen.findByRole("region", { name: "Prices by service type" });
    expect(rates).toHaveTextContent("$230.00");
    expect(document.body).not.toHaveTextContent("$195.00");
    expect(document.body).not.toHaveTextContent("Default client price");
  });
});
