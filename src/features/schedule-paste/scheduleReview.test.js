import { describe, expect, it } from "vitest";
import { houses } from "./scheduleFixtures.js";
import { parseScheduleText } from "./scheduleTextParser.js";
import { agendaPeriods, chooseHouse, reviewSchedule, rowToJobInput } from "./scheduleReview.js";

const today = "2026-12-22";
const job = (values) => ({ id: "job-1", propertyId: "beach", scheduledDate: "2026-12-28", scheduledStart: "11:00", operationalStatus: "UNASSIGNED", ...values });

function review(text, { jobs = [], edits = {}, answers = {}, ...options } = {}) {
  const { services } = parseScheduleText(text, { today, properties: houses });
  return reviewSchedule({ services, properties: houses, jobs, edits, answers, today, ...options });
}

describe("a new service", () => {
  it("is ready to create with the same defaults as the form", () => {
    expect(review("Beach House 28/12")[0]).toMatchObject({
      status: "ready", isSelected: true, date: "2026-12-28", time: "11:00", isTimeAssumed: true, serviceType: "STANDARD", cleanerCount: 1, notes: [],
    });
    expect(review("Beach House 28/12 9h")[0]).toMatchObject({ time: "09:00", isTimeAssumed: false });
  });

  it("becomes the same record the form would save, and never carries the pasted text", () => {
    const [row] = review("Beach House 28/12 10h, 2 cleaners, guest: John Smith, code 1234");
    const input = rowToJobInput(row);
    expect(input).toMatchObject({
      propertyId: "beach", propertyName: "Beach House", clientId: "ana", clientName: "Ana Prado", serviceType: "STANDARD",
      scheduledDate: "2026-12-28", scheduledStart: "10:00", notes: "", guestName: "John Smith", requiredCleanerCount: 2,
    });
    expect(JSON.stringify(input)).not.toContain("1234");
  });
});

describe("what is already on the schedule", () => {
  it("is recognized and left out", () => {
    const [row] = review("Beach House 28/12 11h", { jobs: [job()] });
    expect(row).toMatchObject({ status: "scheduled", isSelected: false });
    expect(row.existing.id).toBe("job-1");
  });

  it("shows when the time on the schedule is different", () => {
    expect(review("Beach House 28/12 9h", { jobs: [job()] })[0].notes).toContain("otherTime");
    expect(review("Beach House 28/12", { jobs: [job()] })[0].notes).not.toContain("otherTime");
  });

  it("can still be created when the manager insists", () => {
    expect(review("Beach House 28/12", { jobs: [job()], edits: {} })[0].canCreate).toBe(true);
    const [{ key }] = review("Beach House 28/12", { jobs: [job()] });
    expect(review("Beach House 28/12", { jobs: [job()], edits: { [key]: { isSelected: true } } })[0].isSelected).toBe(true);
  });

  it("does not count a deleted or cancelled service as scheduled, but asks", () => {
    for (const gone of [{ archivedAt: true }, { operationalStatus: "CANCELLED" }]) {
      expect(review("Beach House 28/12", { jobs: [job(gone)] })[0]).toMatchObject({ status: "check", isSelected: false, notes: ["removedBefore"] });
    }
  });

  it("mentions work in the same house the day before or after", () => {
    const [row] = review("Beach House 28/12", { jobs: [job({ scheduledDate: "2026-12-29" })] });
    expect(row).toMatchObject({ status: "ready", isSelected: true, notes: ["nextDay"] });
    expect(row.nearby.scheduledDate).toBe("2026-12-29");
  });

  it("ignores other houses", () => {
    expect(review("Beach House 28/12", { jobs: [job({ propertyId: "verde" })] })[0].status).toBe("ready");
  });
});

describe("what needs the manager", () => {
  it.each([
    ["Beach House 20/12", "past"], ["Beach House segunda 29/12", "weekdayMismatch"], ["Sunsett 28/12", "houseGuess"],
    ["Beach House check-in 28/12", "arrival"], ["Pode cancelar a Beach House 28/12", "cancels"], ["Mudar a Beach House para 28/12", "moves"], ["Beach House 28/12\nops, errei", "corrects"],
    ["Estou viajando com a família e volto dia 30/12\nBeach House precisa de limpeza", "dateGuess"], ["Beach House 28/12/2027", "farAhead"], ["Beach House toda sexta", "repeats"],
  ])("%s starts unmarked with a reason", (text, note) => {
    const [row] = review(text);
    expect(row).toMatchObject({ status: "check", isSelected: false, canCreate: true });
    expect(row.notes).toContain(note);
  });

  it.each([["Chalé azul 28/12", "house"], ["Loft 28/12", "house"], ["Beach House 11h", "date"], ["Beach House 05/01", "date"], ["Beach House next Friday", "date"]])(
    "%s waits for an answer", (text, question) => {
      expect(review(text)[0]).toMatchObject({ status: "question", question, canCreate: false, isSelected: false });
    });

  it("is ready as soon as she answers", () => {
    const [{ key }] = review("Loft 28/12");
    expect(review("Loft 28/12", { edits: { [key]: { propertyId: "loft2" } } })[0]).toMatchObject({ status: "ready", isSelected: true });
    const [guess] = review("Sunsett 28/12");
    expect(review("Sunsett 28/12", { edits: { [guess.key]: { propertyId: "sunset" } } })[0]).toMatchObject({ status: "ready", notes: [] });
  });

  it("answers the same unknown house once for the whole text", () => {
    const text = "Chalé azul 28/12\nChalé azul 31/12\nBeach House 29/12";
    const houseIds = (state) => review(text, state).map((row) => row.property?.id);
    let state = { edits: {}, answers: {} };
    const choose = (index, propertyId) => { state = chooseHouse(state, review(text, state)[index], propertyId); };
    choose(0, "verde");
    expect(houseIds(state)).toEqual(["verde", "verde", "beach"]);
    // The other row can still be a different house, and correcting the first answer never touches it.
    choose(1, "sunset");
    expect(houseIds(state)).toEqual(["verde", "sunset", "beach"]);
    choose(0, "maple");
    expect(houseIds(state)).toEqual(["maple", "sunset", "beach"]);
    choose(2, "loft1");
    expect(houseIds(state)).toEqual(["maple", "sunset", "loft1"]);
  });

  it("asks for the house once when the message has only dates", () => {
    const state = chooseHouse({ edits: {}, answers: {} }, review("24/12 11h\n26/12\n31/12")[0], "beach");
    expect(review("24/12 11h\n26/12\n31/12", state).map((row) => row.property?.id)).toEqual(["beach", "beach", "beach"]);
  });

  it("checks the date again after she changes it", () => {
    const [{ key }] = review("Beach House 20/12");
    expect(review("Beach House 20/12", { edits: { [key]: { date: "2026-12-29" } } })[0]).toMatchObject({ status: "ready", notes: [] });
    expect(review("Beach House 20/12", { jobs: [job()], edits: { [key]: { date: "2026-12-28" } } })[0].status).toBe("scheduled");
  });

  it("shows a repeated line only once as new", () => {
    const rows = review("Beach House 28/12 11h\nBeach House 28/12\nBeach House 28/12 15:00");
    expect(rows.map((row) => row.status)).toEqual(["ready", "check", "check"]);
    expect(rows[1].notes).toEqual(["repeated"]);
    expect(rows[2].notes).toEqual(["repeated"]);
  });
});

describe("the price of each row", () => {
  it("follows the type of service", () => {
    const priced = houses.map((house) => ({ ...house, defaultClientPrice: 150, defaultCleanerPrice: 90 }));
    const { services } = parseScheduleText("Beach House 28/12\nCasa Verde 28/12 deep clean", { today, properties: priced });
    const rows = reviewSchedule({ services, properties: priced, jobs: [], edits: {}, answers: {}, today });
    expect(rows[0].prices).toMatchObject({ clientPrice: "150", cleanerPayout: "90" });
    expect(rows[1].prices).toMatchObject({ clientPrice: "", cleanerPayout: "" });
  });
});

describe("the part of the schedule to read", () => {
  it("covers one day around every date, in stretches of at most a month", () => {
    expect(agendaPeriods([])).toEqual([]);
    expect(agendaPeriods(["2026-12-31", "2026-12-28", null])).toEqual([{ start: "2026-12-27", end: "2027-01-01" }]);
    expect(agendaPeriods(["2026-12-28", "2027-03-10"])).toEqual([{ start: "2026-12-27", end: "2026-12-29" }, { start: "2027-03-09", end: "2027-03-11" }]);
    const periods = agendaPeriods(Array.from({ length: 60 }, (_, day) => new Date(Date.UTC(2027, 0, 1 + day)).toISOString().slice(0, 10)));
    expect(periods.length).toBeGreaterThan(1);
    expect(periods[0].start).toBe("2026-12-31");
    expect(periods.at(-1).end).toBe("2027-03-02");
  });
});
