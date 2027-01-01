import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OfferReminder } from "./OfferReminder.jsx";

const now = Date.parse("2026-11-14T18:00:00Z");
const hoursAgo = (hours) => ({ toMillis: () => now - hours * 3_600_000, toDate: () => new Date(now - hours * 3_600_000) });
const mode = "FIRST_ACCEPT_WINS";
const job = {
  id: "job", schemaVersion: 2, offerDistributionMode: mode, operationalStatus: "OFFERED", scheduledDate: "2026-11-30",
  requiredCleanerCount: 1, assignedCleanerIds: [], checklistContextRevision: 4,
  automaticOfferBatch: { version: 2, capacity: 1, openingContextRevision: 4, currentContextRevision: 4 },
};
const offer = (cleanerId, change) => ({
  id: cleanerId, cleanerId, offerDistributionMode: mode, status: "PENDING", automaticOfferBatchVersion: 2,
  offeredChecklistContextRevision: 4, publicOfferExpiresAt: hoursAgo(-96), createdAt: hoursAgo(72), ...change,
});
const names = { ana: "Ana", bea: "Bea", cris: "Cris" };
const show = (offers, onRemind = vi.fn(), language = "pt") => render(
  <OfferReminder job={job} offers={offers} cleanerNamesById={names} language={language} onRemind={onRemind} />,
);
const button = () => screen.queryByRole("button", { name: "Lembrar quem não respondeu" });

beforeEach(() => vi.spyOn(Date, "now").mockReturnValue(now));
afterEach(() => vi.restoreAllMocks());

it("reminds everybody in one tap and says who has no notification on the phone", async () => {
  let finish;
  const onRemind = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
  show([offer("ana"), offer("bea"), offer("cris", { status: "DECLINED" })], onRemind);
  fireEvent.click(button());
  fireEvent.click(button());
  expect(button()).toBeDisabled();
  finish({ reminded: ["ana", "bea"], missed: ["bea"] });
  expect(await screen.findByRole("status")).toHaveTextContent(
    "1 cleaner avisada. Sem aviso no celular: Bea. Mande pelo WhatsApp.",
  );
  expect(onRemind).toHaveBeenCalledOnce();
});

it("is not there when nobody can be reminded, and says when the last one went out", () => {
  const { unmount } = show([offer("ana", { createdAt: hoursAgo(2) }), offer("bea", { status: "DECLINED" })]);
  expect(button()).toBeNull();
  expect(document.body).toHaveTextContent(/^$/);
  unmount();
  show([offer("ana", { remindedAt: hoursAgo(3) }), offer("bea", { remindedAt: hoursAgo(3) })]);
  expect(button()).toBeNull();
  expect(screen.getByText(/^Lembrete enviado: 14 de nov\. de 2026, /)).toBeVisible();
});

it("lets the manager try again when it could not be sent", async () => {
  const onRemind = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ reminded: [], missed: [] });
  show([offer("ana")], onRemind);
  fireEvent.click(button());
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível enviar o lembrete. Tente de novo.");
  await waitFor(() => expect(button()).toBeEnabled());
  fireEvent.click(button());
  expect(await screen.findByRole("status")).toHaveTextContent("Ninguém para lembrar agora.");
  expect(screen.queryByRole("alert")).toBeNull();
});
