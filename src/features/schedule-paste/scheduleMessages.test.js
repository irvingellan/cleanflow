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
    ["a leak and the technician's visit", ["Passei na Beach House hoje e a lava-louças está vazando água no piso da cozinha. O técnico só tem horário quarta 23/12 às 10h, só te avisando caso precise passar por lá!"]],
    ["a family's holiday", ["Eu e minha família vamos tirar férias na Casa Verde de 26/12 até 03/01, então não precisa agendar faxina nenhuma."]],
    ["a tax form", ["My accountant needs your updated W-9 for all 2026 cleaning invoices billed to Loft 1 before Jan 15 at 5:00 PM."]],
    ["a short errand", ["Vou na Beach House amanhã às 10h"]],
    ["a dinner", ["Jantar na Beach House sexta às 19h"]],
    ["a photo session", ["Photos at Loft 1 tomorrow 2pm"]],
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

  it("marks only the house the sentence asks to clean", () => {
    expect(read("Preciso de limpeza na Beach House sexta às 11h. Vou passar na Casa Verde segunda às 9h pra pegar uma encomenda que chegou."))
      .toEqual(["beach|2026-12-25|11:00*", "verde|2026-12-28|09:00"]);
    expect(read("A Beach House precisa de faxina sábado às 11h, a última família deixou muita areia espalhada pela sala"))
      .toEqual(["beach|2026-12-26|11:00*"]);
  });

  it("marks a list line with names or a remark after it", () => {
    expect(read("Loft 2 - segunda 28/12 às 10h - ligar p/ Bruno se faltar toalha")).toEqual(["loft2|2026-12-28|10:00*"]);
    expect(read("Sexta 25/12:", "Loft 1 - Smith out 11am (Jones in 4pm)")).toEqual(["loft1|2026-12-25|11:00*"]);
    expect(read("Ana Souza - Beach House - 28/12 11h")).toEqual(["beach|2026-12-28|11:00*"]);
  });

  it("marks a longer request", () => {
    expect(read("Oi, a Casa Verde vai precisar de limpeza nos dias 29/12 e 08/01, sempre entre 9h e 12h.")).toEqual(["verde|2026-12-29|09:00*", "verde|2027-01-08|09:00*"]);
    expect(read("Beach House", "Los huéspedes Mateo Silva y familia entran el 26/12 a las 15:00 y hacen check-out el 30/12 a las 10:30.")).toEqual(["beach|2026-12-30|10:30*"]);
  });

  it("reads messages copied on Android, whose heading has no year", () => {
    expect(read("[20/12, 10:11] Eu: Caiu certinho Carla, obrigada!", "[20/12, 10:15] Carla Nunes: Vou precisar da Casa Verde na quarta entre 10h e 12h.",
      "[12/20, 10:16 AM] Carla Nunes: Boas festas pra vocês!")).toEqual(["verde|2026-12-23|10:00*"]);
  });

  it("does not take the number of people for an hour", () => {
    expect(read("Sunset Villa — 03/01 às 11:00 — 3 pessoas — $250", "Beach House — 28/12 10h - 2 pessoas")).toEqual(["sunset|2027-01-03|11:00*", "beach|2026-12-28|10:00*"]);
  });

  it("reads a lone number after the name of the day as the hour", () => {
    expect(read("Casa Lakeview: Friday 10 - guest Ryan Bell", "Loft 2: Saturday 3 to 5 - deep clean $180")).toEqual(["maple|2026-12-25|10:00*", "loft2|2026-12-26|15:00*"]);
    expect(read("9 hillcrest fri 1-4 deep clean $210")).toEqual(["verde|2026-12-25|13:00*"]);
    expect(read("Beach House sexta 9", "Loft 1 amanhã 2")).toEqual(["beach|2026-12-25|09:00*", "loft1|2026-12-23|14:00*"]);
  });

  it("asks about a house nobody registered instead of using the one above", () => {
    expect(read("[Sunset Villa]", "12/26 -> 12/31 (checkout 11:30am) - Tom & Lisa", "[Pine Cottage - 912 Pine St]", "12/29 -> 01/04 (checkout 12pm) - David Kim"))
      .toEqual(["sunset|2026-12-31|11:30*", "?|2027-01-04|12:00"]);
  });

  it("does not repeat a day that titles a cleaning with its own dates", () => {
    expect(read("Sábado 26 de diciembre", "- Sunset Villa — check-in 23/12, check-out 26/12 11:00 — Fam. Morales")).toEqual(["sunset|2026-12-26|11:00*"]);
  });

  it("reads the departures listed under a sentence", () => {
    expect(read("Hola! Te reenvío las dos salidas confirmadas en Beach House:", "1) Huésped: Javier Morales | Entrada: 22 dic | Salida: 25 dic a las 11:00 | $190"))
      .toEqual(["beach|2026-12-25|11:00*"]);
  });

  it("reads a day followed by a colon", () => {
    expect(read("Fri Jan 15: Casa Verde 11:00am (2 cleaners) | Loft 1 1:30pm")).toEqual(["verde|2027-01-15|11:00*", "loft1|2027-01-15|13:30*"]);
    expect(read("Dia 28: Beach House 11h", "Dia 30: Loft 2 10h")).toEqual(["beach|2026-12-28|11:00*", "loft2|2026-12-30|10:00*"]);
  });

  it("does not take the next guests' arrival for a cleaning", () => {
    expect(read("Casa Verde: a família entra dia 28/12 às 15h e sai dia 2 de janeiro às 11h. O próximo hóspede só entra dia 3 de janeiro às 16h")).toEqual(["verde|2027-01-02|11:00*"]);
    expect(read("Casa Lakeview:", "- 28/12 - 11:00 (sai família Costa, entra próximo dia 29 às 16h)", "- 04/01 - 10:30")).toEqual(["maple|2026-12-28|11:00*", "maple|2027-01-04|10:30*"]);
    expect(read("Necesito limpieza en 9 Hillcrest Dr mañana a las 2, vienen mis papás el jueves")).toEqual(["verde|2026-12-23|14:00*"]);
    expect(read("Beach House semana que vem na quinta às 11h")).toEqual(["beach|2026-12-31|11:00*"]);
    expect(read("Sunset Villa - amanhã às 13h (próx entra quinta 16h)")).toEqual(["sunset|2026-12-23|13:00*"]);
  });

  it("reads a line that names the client's house", () => {
    expect(read("casa da dora quinta as 3 - 2 meninas $230 cod 7740#")).toEqual(["sunset|2026-12-24|15:00"]);
  });

  it("reads the column with the departure time", () => {
    expect(read("Fecha salida\tCheck-out\tCasa\tNotas", "24/12/2026\t10:30\tLoft 2\tcódigo 6204")).toEqual(["loft2|2026-12-24|10:30*"]);
    expect(read("Imóvel\tHóspede\tEntrada\tSaída\tHorário saída\tValor", "Beach House\tLucas Ferreira\t23/12\t26/12\t10:30\t$220")).toEqual(["beach|2026-12-26|10:30*"]);
    expect(read("Property\tCheck-in\tCheck-out\tCheckout time", "Loft 1\t01/11\t01/15\t11:30")).toEqual(["loft1|2027-01-15|11:30*"]);
  });

  it("reads a booking that calls the guest a traveler", () => {
    expect(read("Property: Loft 2", "Traveler: Kevin Morales (2 adults)", "Arrival: Dec 26", "Departure: Dec 30")).toEqual(["loft2|2026-12-30|-*"]);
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

it("asks which house a dated line without a known name is", () => {
  expect(read("Friday, anytime — Ana Prado's rental (TBD which unit)")).toEqual(["?|2026-12-25|-"]);
});

it("shows a line with a day it could not use", () => {
  const line = "On Friday I will know about the other places we manage downtown";
  expect(parse("Tomorrow, 11:00 — 77 Ocean Blvd", line).ignoredLines).toEqual([line]);
});
