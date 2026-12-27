import { useEffect, useState } from "react";
import { localDateKey } from "../cleaner-hub/cleanerAgendaModel.js";
import { defaultRepeatMonths, nextRepeatDates, repeatDates, repeatPlan, repeatRule, repeatUntil } from "./repeatDates.js";
import { getPropertyJobsFrom } from "./repeatService.js";

const typingPause = 300;
const later = (first, second) => (first > second ? first : second);

/**
 * What a repetition is going to create: the rule, its days, and what the house already has on them.
 * `last` is a service that already exists, so the days come after it; `fixedRule` continues a known repetition.
 */
export function useRepeatDraft({ propertyId, start = "", last = null, fixedRule = null }) {
  const [frequency, setFrequency] = useState("");
  const [extraWeekdays, setExtraWeekdays] = useState([]);
  const [chosenMonths, setMonths] = useState(null);
  const [choices, setChoices] = useState({});
  const [agenda, setAgenda] = useState(null);
  const today = localDateKey();

  // Typing a year goes through 0002, 0020 and 0202. Only a real year counts.
  const first = (last ?? start) >= "2000" ? last ?? start : "";
  const rule = fixedRule ?? repeatRule(frequency, first, extraWeekdays);
  const from = last ? later(first, today) : first;
  const months = chosenMonths ?? defaultRepeatMonths(rule?.frequency);
  const range = { until: repeatUntil(from, months) };
  const { dates, isCut } = last ? nextRepeatDates(rule, { last: first, today, ...range }) : repeatDates(rule, { start: first, ...range });
  const agendaKey = rule && propertyId ? `${propertyId}|${from}` : null;
  const known = agenda?.key === agendaKey ? agenda : null;
  const planWith = (jobs) => repeatPlan(dates, { houseJobs: jobs, choices });
  const days = planWith(known?.jobs ?? []);
  const selectedDates = days.filter((day) => day.isSelected).map((day) => day.date);

  useEffect(() => {
    if (!agendaKey) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      getPropertyJobsFrom(propertyId, from).then(
        (read) => { if (current) setAgenda({ key: agendaKey, ...read }); },
        () => { if (current) setAgenda({ key: agendaKey, jobs: [], hasError: true }); },
      );
    }, typingPause);
    return () => { current = false; clearTimeout(timer); };
  }, [agendaKey, propertyId, from]);

  /** Right before creating: "ready", "changed" when a day she marked is taken now, or "unchecked". */
  async function check() {
    let fresh;
    try {
      fresh = await getPropertyJobsFrom(propertyId, from);
    } catch {
      return "unchecked";
    }
    setAgenda({ key: agendaKey, ...fresh });
    const before = new Map(days.map((day) => [day.date, day.existing?.id]));
    const isSame = planWith(fresh.jobs).every((day) => !selectedDates.includes(day.date) || before.get(day.date) === day.existing?.id);
    return isSame ? "ready" : "changed";
  }

  return {
    frequency, setFrequency, rule, months, setMonths, from, days, isCut, selectedDates, check,
    weekdays: rule?.weekdays ?? [],
    toggleWeekday: (weekday) => setExtraWeekdays((current) => (current.includes(weekday) ? current.filter((day) => day !== weekday) : [...current, weekday])),
    toggleDay: (date, isSelected) => setChoices((current) => ({ ...current, [date]: isSelected })),
    agendaState: !agendaKey ? "idle" : !known ? "loading" : known.hasError ? "error" : known.isPartial ? "partial" : "ready",
  };
}
