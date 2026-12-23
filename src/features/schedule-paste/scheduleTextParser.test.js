import { describe, expect, it } from "vitest";
import { parseScheduleText } from "./scheduleTextParser.js";
import { houses } from "./scheduleFixtures.js";

const today = "2026-12-22"; // Tuesday
const parse = (text, options = {}) => parseScheduleText(text, { today, properties: houses, ...options });
/** house | date | time, in the order of the text. */
const rows = (text, options) => parse(text, options).services
  .map((service) => [service.propertyId ?? service.propertyOptions.join("/"), service.date ?? "?", service.time ?? "-"].join(" "));

describe("one line typed by hand", () => {
  it.each([
    ["Beach House 28/12 às 11h", "beach 2026-12-28 11:00"],
    ["beach house sexta 10h", "beach 2026-12-25 10:00"],
    ["Casa Verde amanhã", "verde 2026-12-23 -"],
    ["Dec 28 at 10am - 1820 Maple St", "maple 2026-12-28 10:00"],
    ["Loft 2 28/12 11h", "loft2 2026-12-28 11:00"],
    ["Loft 2, 28 de dezembro", "loft2 2026-12-28 -"],
    ["4100 March Ln 12/28 11am", "sunset 2026-12-28 11:00"],
    ["casa verde el 28 a las 11", "verde 2026-12-28 11:00"],
  ])("%s", (text, row) => expect(rows(text)).toEqual([row]));
});

describe("a message from a client", () => {
  it("reads several dates of one house", () => {
    expect(rows("Hi! Check outs at Beach House: 12/28, 12/31 and 1/3. Thanks!"))
      .toEqual(["beach 2026-12-28 -", "beach 2026-12-31 -", "beach 2027-01-03 -"]);
  });

  it("reads several houses, each with its own dates and times", () => {
    expect(rows("Loft 1 28/12 11h e 31/12 10h, Casa Verde 29/12 às 9h"))
      .toEqual(["loft1 2026-12-28 11:00", "loft1 2026-12-31 10:00", "verde 2026-12-29 09:00"]);
    expect(rows("28/12: Loft 1, Casa Verde e Beach House"))
      .toEqual(["loft1 2026-12-28 -", "verde 2026-12-28 -", "beach 2026-12-28 -"]);
    expect(rows("Loft 1 e Casa Verde 28/12 11h")).toEqual(["loft1 2026-12-28 11:00", "verde 2026-12-28 11:00"]);
  });

  it("drops the WhatsApp heading and counts tomorrow from the day of the message", () => {
    expect(rows("[12/21/26, 10:42:13 AM] Ana: Beach House amanhã 11am")).toEqual(["beach 2026-12-22 11:00"]);
    expect(rows("[10:42, 21/12/2026] Ana Prado: Beach House 28/12")).toEqual(["beach 2026-12-28 -"]);
    expect(rows("21/12/2026 10:42 - Ana: Casa Verde 28/12 11h")).toEqual(["verde 2026-12-28 11:00"]);
    expect(rows("28/12/2026 11:00 - Casa Verde: 2 cleaners")).toEqual(["verde 2026-12-28 11:00"]);
  });

  it("never reads phones, prices, codes or links as part of the schedule", () => {
    expect(rows("Beach House 28/12 $150, code 1234#, call (555) 010-2030, https://example.com/12/31")).toEqual(["beach 2026-12-28 -"]);
  });

  it("leaves small talk out and says which lines were not used", () => {
    const result = parse("Oi Gabi, bom dia!\nBeach House 28/12\nObrigada, bjs");
    expect(result.services).toHaveLength(1);
    expect(result.ignoredLines).toEqual(["Oi Gabi, bom dia!", "Obrigada, bjs"]);
  });

  it("reads a stay as a cleaning on the way out", () => {
    const [service] = parse("Beach House: Dec 28 - Jan 2").services;
    expect(service).toMatchObject({ propertyId: "beach", date: "2027-01-02", stayFrom: "2026-12-28", notes: ["stay"] });
  });
});

describe("lists with headings", () => {
  it("puts the houses under each date", () => {
    expect(rows("Segunda 28/12\n\nBeach House 11h\nLoft 1 10h\n\nTerça 29/12\nCasa Verde"))
      .toEqual(["beach 2026-12-28 11:00", "loft1 2026-12-28 10:00", "verde 2026-12-29 -"]);
  });

  it("puts the dates under each house", () => {
    expect(rows("Beach House\n- 28/12 11:00\n- 31/12\nLoft 1\n- 05/01/2027"))
      .toEqual(["beach 2026-12-28 11:00", "beach 2026-12-31 -", "loft1 2027-01-05 -"]);
  });

  it("keeps the house of the line above for more dates", () => {
    expect(rows("Casa Verde 28/12 11h\n31/12 10h\n03/01")).toEqual(["verde 2026-12-28 11:00", "verde 2026-12-31 10:00", "verde 2027-01-03 -"]);
  });

  it("reads cards with one detail per line", () => {
    expect(rows("Beach House\n28/12/2026\n11:00\n\nLoft 2\n29/12/2026\n10:00")).toEqual(["beach 2026-12-28 11:00", "loft2 2026-12-29 10:00"]);
  });
});

describe("tables", () => {
  it("uses the column names when there are any", () => {
    const text = "Property\tCreated\tCheck-in\tCheckout\tTime\tCleaner\tGuest\tPrice\n"
      + "Beach House\t12/01/2026\t12/24/2026\t12/28/2026\t11:00 AM\tMaria\tJohn Smith\t150\n"
      + "Loft 1\t12/02/2026\t12/26/2026\t01/05/2027\t10:00 AM\tMaria\t\t90";
    expect(rows(text)).toEqual(["beach 2026-12-28 11:00", "loft1 2027-01-05 10:00"]);
    expect(parse(text).services[0].guestName).toBe("John Smith");
  });

  it("reads rows without column names", () => {
    expect(rows("28/12/2026\tBeach House\t11:00\tMaria\n29/12/2026\tCasa Verde\t10:00\tJoana")).toEqual(["beach 2026-12-28 11:00", "verde 2026-12-29 10:00"]);
  });

  it("reads tables drawn with bars", () => {
    expect(rows("| Casa | Data |\n|---|---|\n| Casa Verde | 28 de dezembro de 2026 11:00 |")).toEqual(["verde 2026-12-28 11:00"]);
  });

  it("reads the date with time written by Notion", () => {
    expect(rows("Nome\tData\nBeach House\tDecember 28, 2026 11:00 AM (PST)\nLoft 2\tDecember 29, 2026")).toEqual(["beach 2026-12-28 11:00", "loft2 2026-12-29 -"]);
  });
});

describe("other details", () => {
  it("reads the type of service and how many cleaners", () => {
    expect(parse("Beach House 28/12 deep clean, 2 cleaners").services[0]).toMatchObject({ serviceType: "DEEP_CLEANING", cleanerCount: 2 });
    expect(parse("Casa Verde 28/12 pós-obra com três faxineiras").services[0]).toMatchObject({ serviceType: "POST_CONSTRUCTION", cleanerCount: 3 });
    expect(parse("Move out cleaning, Loft 1, Dec 28 at 9am").services[0]).toMatchObject({ serviceType: "MOVE_IN_OUT", time: "09:00" });
    expect(parse("Loft 1 28/12 touch-up").services[0].serviceType).toBe("AIRBNB_TOUCH_UP");
    expect(parse("Beach House 28/12").services[0]).toMatchObject({ serviceType: null, cleanerCount: null, guestName: "" });
  });

  it("reads a guest only when the text names one", () => {
    expect(parse("Beach House 28/12, guest: John Smith, 11am").services[0].guestName).toBe("John Smith");
    expect(parse("Casa Verde 28/12 hóspede: João Souza").services[0].guestName).toBe("João Souza");
    expect(parse("Casa Verde 28/12 guests: 4").services[0].guestName).toBe("");
  });

  it("keeps the words of the source beside each service", () => {
    expect(parse("Oi!\n  Beach House 28/12 11h ").services[0].source).toBe("Beach House 28/12 11h");
  });
});

describe("what needs an answer", () => {
  it("asks once for the order of 05/01 and applies the answer to all", () => {
    const text = "Beach House 05/01\nLoft 1 06/01";
    const open = parse(text);
    expect(open.dateQuestion).toEqual({ text: "05/01", mdy: "2027-05-01", dmy: "2027-01-05" });
    expect(open.services.map((service) => service.date)).toEqual([null, null]);
    expect(rows(text, { dateOrder: "dmy" })).toEqual(["beach 2027-01-05 -", "loft1 2027-01-06 -"]);
    expect(parse(text, { dateOrder: "dmy" }).dateQuestion).toBeNull();
  });

  it("does not ask when another date of the text shows the order", () => {
    expect(rows("Beach House 28/12\nLoft 1 05/01")).toEqual(["beach 2026-12-28 -", "loft1 2027-01-05 -"]);
  });

  it("keeps a service whose house is unknown or doubtful", () => {
    expect(rows("Chalé azul 28/12 11h")).toEqual([" 2026-12-28 11:00"]);
    expect(parse("Chalé azul 28/12 11h").services[0].houseText).toBe("Chalé azul");
    expect(rows("Loft 28/12")).toEqual(["loft1/loft2 2026-12-28 -"]);
  });

  it("keeps a service that only lacks the day", () => {
    expect(rows("Beach House 11h")).toEqual(["beach ? 11:00"]);
    expect(rows("Beach House")).toEqual(["beach ? -"]);
  });

  it("offers both days for next Friday", () => {
    expect(parse("Beach House next Friday").services[0]).toMatchObject({ date: null, dateChoices: ["2026-12-25", "2027-01-01"] });
  });

  it("finds nothing in an empty or unrelated text", () => {
    expect(parse("").services).toEqual([]);
    expect(parse("Feliz natal!\nTe ligo mais tarde").services).toEqual([]);
  });

  it("stops at a safe number of services", () => {
    const result = parse(Array.from({ length: 80 }, () => "Beach House 28/12/2026").join("\n"));
    expect(result.services).toHaveLength(60);
    expect(result.isCut).toBe(true);
  });
});

// Messages written by someone who had not seen the parser. Each one was read wrong at first.
describe("real-life messages that must not be misread", () => {
  it("never gives an unknown house the previous house's name", () => {
    const [, unknown] = parse("Loft 2 28/12 às 10h e Bella Vista 29/12 às 9h").services;
    expect(unknown).toMatchObject({ propertyId: null, date: "2026-12-29", time: "09:00", houseText: "Bella Vista" });
    expect(rows("¿Puedes limpiar Loft 2 mañana a las 10am y Casa del Sol el 28 de diciembre a las 3?"))
      .toEqual(["loft2 2026-12-23 10:00", " 2026-12-28 15:00"]);
    expect(rows("Beach House 24/12 10h\nBella Vista 26/12 12h\nCasa Verde 28/12")).toEqual([
      "beach 2026-12-24 10:00", " 2026-12-26 12:00", "verde 2026-12-28 -",
    ]);
  });

  it("starts a new house when a heading is not registered", () => {
    expect(rows("Casa Verde:\n28/12 11h\nBella Vista:\n29/12\n31/12")).toEqual(["verde 2026-12-28 11:00", " 2026-12-29 -", " 2026-12-31 -"]);
    expect(parse("Bella Vista\n28/12\n31/12").services.map((service) => service.houseText)).toEqual(["Bella Vista", "Bella Vista"]);
    expect(rows("Segue a agenda:\n28/12\nBeach House\nLoft 2")).toEqual(["beach 2026-12-28 -", "loft2 2026-12-28 -"]);
  });

  it("keeps the house when the words between two dates are only small talk", () => {
    expect(rows("Beach House dia 28/12 às 11h e também preciso no dia 31/12 às 10h")).toEqual(["beach 2026-12-28 11:00", "beach 2026-12-31 10:00"]);
  });

  it("shows an unregistered house in a list of the day", () => {
    expect(rows("28/12\nBeach House\nBella Vista\nLoft 2")).toEqual(["beach 2026-12-28 -", " 2026-12-28 -", "loft2 2026-12-28 -"]);
    expect(rows("28/12: Beach House, Bella Vista, Loft 2")).toEqual(["beach 2026-12-28 -", " 2026-12-28 -", "loft2 2026-12-28 -"]);
  });

  it("shows an unregistered house that comes first in the sentence", () => {
    const [unknown, known] = parse("Sexta limpar Casa Azul às 8h e Casa Verde às 10h.").services;
    expect(unknown).toMatchObject({ propertyId: null, houseText: "Casa Azul", date: "2026-12-25", time: "08:00" });
    expect(known).toMatchObject({ propertyId: "verde", date: "2026-12-25", time: "10:00" });
    expect(parse("New client: Oceanview Cottage (880 Coast Hwy) on Dec 29 at 4, quoted $250.").services)
      .toMatchObject([{ propertyId: null, date: "2026-12-29", time: "16:00" }]);
  });

  it("keeps the dates of a message that never says which house", () => {
    expect(rows("Qui 24/12 - 11h\nSáb 26/12 - às 5\n31/12")).toEqual([" 2026-12-24 11:00", " 2026-12-26 17:00", " 2026-12-31 -"]);
    expect(rows("Confirmando casa da Dora:\nQui 24/12 - 11h\nSáb 26/12 - às 5\nPagar $220 por faxina.")).toEqual(["sunset 2026-12-24 11:00", "sunset 2026-12-26 17:00"]);
  });

  it("does not turn small talk into a house", () => {
    expect(rows("Preciso das duas unidades limpas no dia 27/12\nLoft 1 sai às 11h e Loft 2 sai às 13h\nSe precisar me liga")).toEqual(["loft1 2026-12-27 11:00", "loft2 2026-12-27 13:00"]);
    expect(rows("Amanhã é feriado? Preciso confirmar com a Ana.")).toEqual([]);
    expect(rows("Te ligo amanhã às 10h, pode ser?")).toEqual([]);
  });

  it("asks for the day when the message gives a house and a time only", () => {
    expect(rows("A Dora pediu pra limpar a Sunset Villa entre 11h e 14h, mas ainda não mandou o dia certinho.")).toEqual(["sunset ? 11:00"]);
  });

  it("doubts a day that was only mentioned in the sentence before", () => {
    const [service] = parse("Estou viajando com a família e volto dia 30/12\nBeach House precisa de limpeza").services;
    expect(service).toMatchObject({ propertyId: "beach", date: "2026-12-30", notes: ["dateGuess"] });
  });

  it("recognizes a swapped letter in a short name", () => expect(rows("* Lfot 2 26/12 entre 12h e 16h")).toEqual(["loft2 2026-12-26 12:00"]));

  it("ignores a house that is only mentioned", () => {
    expect(rows("Acabei de mandar o Zelle de $540 referente às limpezas da semana passada (Beach House e Maple). Confirma se caiu?")).toEqual([]);
    expect(rows("Did your crew find a black phone charger at Loft 2 yesterday? The guest asked about it.")).toEqual([]);
    expect(rows("My friend Carla gave me your number. What are your rates for a 3 bed 2 bath? Mark (831) 555-0199")).toEqual([]);
    expect(rows("Bom dia Dora! Me passa as datas\nSunset Villa 27/12 às 11h")).toEqual(["sunset 2026-12-27 11:00"]);
  });

  it("cleans on the way out when arrivals are listed too", () => {
    expect(rows("1820 Maple St:\nCheck-in: 25/12 às 15h\nCheck-out: 28/12 às 11h\nPróximo hóspede entra 28/12 às 16h")).toEqual(["maple 2026-12-28 11:00"]);
    expect(rows("Casa Verde:\nStay 1: Mon Dec 28 -> Thu Dec 31 (checkout 11:00am, checkin 4:00pm)\nStay 2: Thu Dec 31 -> Sun Jan 3 (checkout 10:00am)"))
      .toEqual(["verde 2026-12-31 11:00", "verde 2027-01-03 10:00"]);
  });

  it("completes the time from the next line, without the door code", () => {
    expect(rows("Limpieza en Casa Verde, reserva del 26 al 30 de diciembre.\nSalida 11am / entrada 4pm. Clave de la puerta: 3914#. Gracias!")).toEqual(["verde 2026-12-30 11:00"]);
  });

  it("keeps the cells of a copied table apart", () => {
    expect(rows("Beach House\tDec 27\tout 11 / in 4\t$190\nSunset Villa\tJan 5\t-\t$230")).toEqual(["beach 2026-12-27 11:00", "sunset 2027-01-05 -"]);
    expect(rows("Beach House Dec 27 out 11 / in 4")).toEqual(["beach 2026-12-27 11:00"]);
  });
});

it("keeps the words that could be more than one house", () => {
  expect(parse("limpar o Loft 28/12").services[0]).toMatchObject({ propertyId: null, propertyOptions: ["loft1", "loft2"], houseText: "Loft" });
  expect(parse("Casa\tData\nLoft\t28/12").services[0]).toMatchObject({ propertyId: null, houseText: "Loft" });
  expect(parse("Cedar Ave 28/12 11h").services[0]).toMatchObject({ propertyOptions: ["loft1", "loft2"], houseText: "Cedar Ave" });
});

describe("typed in a hurry on the phone", () => {
  it("knows the usual abbreviations", () => {
    expect(rows("oi gabi amh precisa limpar a casa verde as 2 c/ 2 meninas")).toEqual(["verde 2026-12-23 14:00"]);
    expect(parse("casa verde hj as 5 c/ 2 meninas").services).toMatchObject([{ date: "2026-12-22", time: "17:00", cleanerCount: 2 }]);
    expect(rows("bom dia! seg tem beach house das 10 as 14 e loft 1 as 15h e tb a lakeview sem hora ainda"))
      .toEqual(["beach 2026-12-28 10:00", "loft1 2026-12-28 15:00", "maple 2026-12-28 -"]);
  });

  it("recognizes misspelled names before reading their number as an hour", () => {
    expect(rows("Limpezas de sab (26/12):\n1. Sunsent Vila - 1h\n2. Loftt 2 - 3h")).toEqual(["sunset 2026-12-26 13:00", "loft2 2026-12-26 15:00"]);
  });

  it("keeps the heading's house beside the guest's name", () => {
    expect(rows("== Loft 1 ==\nHospede Marcos: entrada 22/12 15h / saida 26/12 11h\nProximo hospede entra 26/12 16h\n\n== Casa Lakeview ==\nFamilia Rocha: check-in 24/12 16h, check-out 29/12 10h\nNovo check-in dia 30/12 as 15h"))
      .toEqual(["loft1 2026-12-26 11:00", "maple 2026-12-29 10:00"]);
    expect(rows("Reserva na 1820 Maple St: hospede Julio fica de 23/12 a 27/12, sai as 10h. Proxima entrada so dia 28 as 15h.")).toEqual(["maple 2026-12-27 10:00"]);
  });

  it("keeps the house in the next message, but doubts it", () => {
    const [first, second] = parse("[19/12/2026, 14:22] Carla: precisa fazer a casa verde amanha as 10h\n[19/12/2026, 14:25] Carla: e tb na quarta as 14h pq chega visita").services;
    expect(first).toMatchObject({ propertyId: "verde", date: "2026-12-20", time: "10:00", isHouseGuess: false });
    expect(second).toMatchObject({ propertyId: "verde", date: "2026-12-23", time: "14:00", isHouseGuess: true });
  });

  it("asks which house when only the day and the hour are clear", () => {
    expect(rows("gabi hj precisa fazer a da praia as 5")).toEqual([" 2026-12-22 17:00"]);
  });

  it("reads a bare hour in the time column of a table", () => {
    expect(rows("| Date | House | Start |\n|---|---|---|\n| Dec 23 | 77 Ocean Blvd | 11 |\n| Dec 26 | Loft 2 | 2 |")).toEqual(["beach 2026-12-23 11:00", "loft2 2026-12-26 14:00"]);
  });
});

describe("a message that corrects itself", () => {
  const read = (text) => parse(text).services.map(({ propertyId, date, time, notes }) => [propertyId, date, time, ...notes].join(" "));

  it("marks what came before and after the correction", () => {
    expect(read("pode agendar a beach house dia 27 as 10h\nops errei o horario\nna verdade o check out e as 11:30")).toEqual(["beach 2026-12-27 11:30 corrects"]);
    expect(read("limpar o loft 1 sabado as 11\ndesculpa confundi as reservas\ne o loft 2 no domingo")).toEqual(["loft1 2026-12-26 11:00 corrects", "loft2 2026-12-27  corrects"]);
    expect(read("Please schedule 1820 Maple St for Dec 26 at 10am\nWait sorry wrong date\nCheckout is Sunday Dec 27 at 11am")).toEqual(["maple 2026-12-26 10:00 corrects", "maple 2026-12-27 11:00 corrects"]);
  });
});

describe("a message that cancels or moves a service", () => {
  const notes = (text) => parse(text).services.map((service) => service.notes);

  it.each([
    "Pode cancelar a Beach House 28/12", "Please cancel Beach House 12/28", "Beach House 28/12 não precisa mais", "No need to clean Beach House 12/28",
    "O técnico vai na Beach House dia 28/12 às 9h\nNão precisa ir limpar", "Cancelar:\nBeach House 28/12",
  ])("warns that %j may be a cancellation", (text) => expect(notes(text)).toEqual([["cancels"]]));

  it.each(["Pode mudar a Beach House para 28/12?", "Can we reschedule Beach House to Dec 28", "Beach House remarcada para 28/12", "Beach House foi adiada, agora é 28/12"])(
    "warns that %j may move a service", (text) => expect(notes(text)).toEqual([["moves"]]));

  it("shows both days of a change", () => {
    expect(rows("Consegue mudar a Beach House do dia 26 pro dia 28 as 11h?").map((row) => row.slice(0, 16))).toEqual(["beach 2026-12-26", "beach 2026-12-28"]);
  });

  it("does not take a move-out or ordinary words for a change", () => {
    expect(notes("Beach House move out 28/12\nCasa Verde 29/12 trocar lençóis\nLoft 2 30/12 limpeza de mudança")).toEqual([[], [], []]);
  });
});
