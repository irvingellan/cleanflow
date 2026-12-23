import { describe, expect, it } from "vitest";
import { houses } from "./scheduleFixtures.js";
import { reviewSchedule } from "./scheduleReview.js";
import { parseScheduleText } from "./scheduleTextParser.js";

const today = "2026-12-22"; // a Tuesday
const parse = (...lines) => parseScheduleText(lines.join("\n"), { today, properties: houses });

/** "house|day|time": "-" when the text gives no time, "*" when the row starts marked. */
const read = (...lines) => reviewSchedule({ services: parse(...lines).services, properties: houses, jobs: [], edits: {}, today })
  .map((row) => `${row.property?.id ?? "?"}|${row.date ?? "?"}|${row.isTimeAssumed ? "-" : row.time}${row.isSelected ? "*" : ""}`);
const marked = (...lines) => read(...lines).filter((row) => row.endsWith("*"));

describe("one cleaning told in several lines", () => {
  it("reads a forwarded e-mail once, with the check-out time", () => {
    expect(read("Assunto: Limpeza Sunset Villa - saída 27/12", "Olá! Dados da reserva em 4100 March Ln:",
      "Hóspede: Sofia Mendes | Entrada: 23/12/2026 15:00 | Saída: 27/12/2026 11:00", "O próximo hóspede entra em 27/12 às 16:00."))
      .toEqual(["sunset|2026-12-27|11:00*"]);
  });

  it("reads a booking confirmation", () => {
    expect(read("New reservation confirmed!", "Listing: 1820, Maple St. (2 bed 1 bath) Casa Lakeview", "Guest: Rachel Kim (2 guests) • Phone: (310) 555-0142",
      "Check-in: Tue, Dec 29, 2026 • 3:00 PM", "Checkout: Sat, Jan 2, 2027 • 11:00 AM", "Nights: 4 | Confirmation code: HM4T7N8W2", "Total payout: $980.00"))
      .toEqual(["maple|2027-01-02|11:00*"]);
  });

  it("reads a calendar event, whose end and address are not other cleanings", () => {
    expect(read("Event: Deep Clean - Casa Verde (3 cleaners)", "Starts: Mon, Jan 4, 2027 at 9:30 AM", "Ends: Mon, Jan 4, 2027 at 1:30 PM", "Location: 9 Hillcrest Dr"))
      .toEqual(["verde|2027-01-04|09:30*"]);
  });

  it("takes the day the guests leave, not the day they come in", () => {
    expect(read("Sunset Villa", "Los huéspedes entran el 26/12 a las 15:00 y hacen check-out el 30/12 a las 10:30.")).toEqual(["sunset|2026-12-30|10:30*"]);
  });

  it("reads a record written as labels and values", () => {
    const lines = ["Sunset Villa (4100 March Ln)", "Status: Agendada", "Tipo: Mid-stay refresh (2 cleaners)", "Data: sábado, 26 de dez", "Janela: 12:00 às 14:00"];
    expect(read(...lines)).toEqual(["sunset|2026-12-26|12:00*"]);
    expect(parse(...lines).services[0].cleanerCount).toBe(2);
  });

  it("takes the address below a day's cleaning as the same cleaning", () => {
    const lines = ["quinta-feira, 24 de dezembro de 2026", "10:00 – 13:00  Limpeza - Casa Lakeview", "Local: 1820 Maple St | 2 cleaners"];
    expect(read(...lines)).toEqual(["maple|2026-12-24|10:00*"]);
    expect(parse(...lines).services[0].cleanerCount).toBe(2);
  });

  it("keeps the doubt of the line it leaves out", () => {
    expect(marked("Assunto: remarcar Casa Verde 26/12", "Limpeza da Casa Verde 26/12 às 11h")).toEqual([]);
  });

  it("does not take a remark in parentheses for another house", () => {
    expect(read("Mañana a las 3 limpieza estándar (2 personas, $180, código 4402*) en Casa Verde")).toEqual(["verde|2026-12-23|15:00*"]);
  });
});

describe("the week a list is about", () => {
  it("does not take the week in the title for a cleaning", () => {
    expect(read("Semana de 28/12 a 03/01", "Seg 28/12 — 9h30 — Sunset Villa", "Qua 30/12 — às 2 — Loft 1")).toEqual(["sunset|2026-12-28|09:30*", "loft1|2026-12-30|14:00*"]);
  });

  it("counts the weekdays from that week", () => {
    expect(read("Week of Jan 4", "Mon Beach House 10am", "Wed Loft 1 9am")).toEqual(["beach|2027-01-04|10:00*", "loft1|2027-01-06|09:00*"]);
    expect(read("Semana que vem:", "Seg Beach House 10h", "Qui Loft 1 às 9h")).toEqual(["beach|2026-12-28|10:00*", "loft1|2026-12-31|09:00*"]);
  });

  it("never puts next week's day in this week", () => {
    expect(read("Semana que vem na quinta preciso limpar a Beach House 10h")).toEqual(["beach|2026-12-31|10:00*"]);
  });
});

describe("messages that may not ask for a cleaning", () => {
  it.each([
    ["a payment", ["Comprovante Zelle recebido", "De: Ana Prado | Valor: $405,00 | Data: 22/12/2026", "Ref: Pagamento das limpezas da semana passada (Beach House e Casa Lakeview)."]],
    ["a payment by house", ["Pagamento recebido", "Beach House 28/12 10h", "Casa Verde 29/12 11h"]],
    ["a new door code", ["Trocamos a senha da fechadura da Sunset Villa (4100 March Ln) para 7390# a partir de hoje."]],
    ["a code that starts another day", ["A partir de sexta a senha da Sunset Villa é 7390#"]],
    ["another visit", ["O encanador vai na Casa Verde sexta às 10h."]],
    ["another visit, in English", ["Pool guy comes to Beach House on Monday 10am"]],
    ["a question about the price", ["Quanto fica a limpeza da Beach House dia 28 às 11h?"]],
    ["thanks for one already done", ["A limpeza de sexta 25/12 na Beach House ficou ótima!"]],
    ["thanks in a longer message", ["Passando só pra agradecer pela limpeza da Sunset Villa hoje às 10h, amei!"]],
    ["a key to drop off", ["Vou passar na sua casa amanhã às 17h pra deixar a cópia da chave da Casa Verde."]],
    ["a call about the houses", ["You're invited to a 20-min call with Carla (Beach House & Loft 1) on Monday, Dec 28 at 3:00 PM"]],
    ["a shopping list", ["Compras p/ sexta 25/12 antes das 10h:", "[ ] 3 galões de água sanitária (deixar na Casa Lakeview)", "[ ] Papel toalha e sacos de lixo grandes p/ Loft 1 e Loft 2"]],
    ["an inspection told in a sentence", ["El señor de la ciudad pasa por 1820 Maple St el lunes 28/12 a las 9:00 AM para revisar los detectores de humo."]],
    ["a client's birthday", ["Aniversário da Carla Nunes dia 28 às 19h"]],
    ["a day without cleaning", ["No hace falta limpiar la Beach House el lunes 28/12 a las 9"]],
    ["a cleaning that changes day", ["Oi, dá pra passar a limpeza do Loft 2 de quinta (24/12) às 11h para sábado (26/12) às 10h?"]],
  ])("does not mark %s", (_name, lines) => expect(marked(...lines)).toEqual([]));

  it("still marks a cleaning that mentions the booking's payment on another line", () => {
    expect(read("Beach House", "Check-out 28/12 11h", "Payment received: $980")).toEqual(["beach|2026-12-28|11:00*"]);
  });

  it("marks a request in the client's own words", () => {
    expect(read("Oi, consegue encaixar o Loft 1 amanhã às 11h e o Loft 2 na sexta às 15h? Me avisa por favor!")).toEqual(["loft1|2026-12-23|11:00*", "loft2|2026-12-25|15:00*"]);
    expect(read("Preciso de alguém na Beach House dia 28 às 11h, o pessoal deixou tudo bagunçado, cheio de areia no sofá")).toEqual(["beach|2026-12-28|11:00*"]);
  });

  it("asks to check a cleaning for today without its time", () => {
    expect(read("Beach House hoje")).toEqual(["beach|2026-12-22|-"]);
    expect(read("Beach House hoje às 15h")).toEqual(["beach|2026-12-22|15:00*"]);
  });
});

it("reads the time from a column named after a window", () => {
  expect(read("Date\tProperty\tWindow\tType", "12/29\t77 Ocean Blvd\t10:00 AM - 1:30 PM\tTurnover")).toEqual(["beach|2026-12-29|10:00*"]);
});

it("shows a line with a day it could not use", () => {
  const line = "Friday, anytime — Ana Prado's rental (TBD which unit)";
  expect(parse("Tomorrow, 11:00 — 77 Ocean Blvd", line).ignoredLines).toEqual([line]);
});
