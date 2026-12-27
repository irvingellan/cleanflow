import { normalizeRepeat } from "./repeatDates.js";

const messages = {
  en: {
    repeat: "Repeat", never: "Does not repeat",
    WEEKLY: "Every week", EVERY_2_WEEKS: "Every 2 weeks", EVERY_3_WEEKS: "Every 3 weeks", EVERY_4_WEEKS: "Every 4 weeks", MONTHLY: "Once a month",
    weekdays: "Days of the week", weekdayLocked: "{day}, the day of the first job",
    until: "Create jobs until", untilOption: "{date} ({months} months)", untilOptionOne: "{date} ({months} month)",
    needDate: "Choose the date of the first job to see the days.",
    days: "Days of the repetition", summary: "{count} jobs, until {date}", summaryOne: "1 job, on {date}", summaryNone: "No day is marked.",
    daysHint: "Tap a day to leave it out or bring it back.",
    checkingAgenda: "Checking what this house already has…",
    existing: "This house already has a job on {count} of these days, so they are left out. Tap one to create it anyway.",
    existingOne: "This house already has a job on one of these days, so it is left out. Tap it to create it anyway.",
    dayTaken: "already has a job",
    agendaError: "The schedule of this house could not be checked, so a repeated job would not be noticed.",
    agendaPartial: "This house has a very long schedule and it was not read completely. Check for repeated jobs.",
    cut: "Only the first {count} fit in one go. You can create more later.",
    laterHint: "Near the end, the app reminds you to create more.",
    guestHint: "Goes only on the first job.",
    noDays: "Mark at least one day.",
    create: "Create {count} jobs", createOne: "Create 1 job", creating: "Creating the jobs…",
    unchecked: "The schedule could not be checked. Nothing was created. Try again.",
    changed: "The schedule changed while you were here. Check the days and create again.",
    createError: "The creation could not be confirmed. Try again: the schedule is checked first, so nothing is repeated.",
    title: "Repeats", loading: "Reading the other dates…", loadError: "The other dates could not be read.",
    goesUntil: "This repetition goes until {date}.",
    endsSoon: "This repetition ends on {date}. Create more dates or stop repeating.",
    ended: "This repetition ended on {date}. Create more dates or stop repeating.",
    stopped: "This repetition was stopped. The app no longer asks for more dates.",
    following: "Next jobs", noFollowing: "There is no other job after this one.", seeAll: "See all {count}",
    more: "Create more dates", again: "Repeat again", stop: "Stop repeating",
    copyThis: "New jobs copy this one: time, prices, notes and number of cleaners. You choose the cleaner afterwards.",
    copyLast: "New jobs copy the last one: time, prices, notes and number of cleaners. You choose the cleaner afterwards.",
    created: "{count} jobs created.", createdOne: "1 job created.",
    needCleaner: "{count} of the next jobs still need a cleaner.", needCleanerOne: "1 of the next jobs still needs a cleaner.",
    assignToo: "Put {name} on them too", assignTooOne: "Put {name} on it too",
    assignTitle: "{name} on the next jobs", assignDays: "Days for {name}", assignChecking: "Checking {name}'s schedule…",
    assignUnchecked: "{name}'s schedule could not be checked. You can still choose the days.",
    dayOff: "unavailable", dayBusy: "has another job",
    offNote: "{name} is unavailable on {count} of these days, so they are left out.",
    offNoteOne: "{name} is unavailable on one of these days, so it is left out.",
    busyNote: "{name} has another job on {count} of these days. Check the times.",
    busyNoteOne: "{name} has another job on one of these days. Check the time.",
    assignHint: "{name} gets a single notice for all of them.",
    assign: "Assign {name} to {count} jobs", assignOne: "Assign {name} to 1 job", assigning: "Assigning…",
    assigned: "{name} is now on {count} more jobs.", assignedOne: "{name} is now on 1 more job.",
    assignChanged: "One of these jobs changed meanwhile. Nothing was assigned. Check the days and try again.",
    assignError: "The assignment could not be confirmed. Check the jobs and try again.",
    stopDays: "Jobs to delete", stopSummary: "{count} jobs will be deleted.", stopSummaryOne: "1 job will be deleted.",
    stopSummaryNone: "No job will be deleted.", stopHint: "Tap a day to keep its job.",
    stopThis: "Delete this one too, on {date}", stopNotice: "Each assigned cleaner gets a single cancellation notice.",
    stopReason: "Why are you deleting them?",
    stopDelete: "Delete {count} jobs and stop", stopDeleteOne: "Delete 1 job and stop", stopOnly: "Stop without deleting", stopping: "Stopping…",
    stopDone: "Repetition stopped. {count} jobs deleted.", stopDoneOne: "Repetition stopped. 1 job deleted.", stopDoneNone: "Repetition stopped. No job was deleted.",
    stopChanged: "One of these jobs changed meanwhile. Nothing was deleted. Check the days and try again.",
    stopError: "It could not be confirmed. Check the jobs and try again.",
    houseRepeats: "Repeats: {rule}",
    homeTitle: "Repetitions ending", homeHint: "Create more dates so no client is left out.",
    homeEnds: "Ends on {date}", homeEnded: "Ended on {date}",
    homeOpen: "{rule}: {count} jobs without a cleaner",
    deleteOnlyThis: "This job repeats and only this one will be deleted. To delete the next ones too, use “Stop repeating” under Repeats.",
  },
  pt: {
    repeat: "Repetir", never: "Não repete",
    WEEKLY: "Toda semana", EVERY_2_WEEKS: "A cada 2 semanas", EVERY_3_WEEKS: "A cada 3 semanas", EVERY_4_WEEKS: "A cada 4 semanas", MONTHLY: "Uma vez por mês",
    weekdays: "Dias da semana", weekdayLocked: "{day}, o dia do primeiro serviço",
    until: "Criar serviços até", untilOption: "{date} ({months} meses)", untilOptionOne: "{date} ({months} mês)",
    needDate: "Escolha a data do primeiro serviço para ver os dias.",
    days: "Dias da repetição", summary: "{count} serviços, até {date}", summaryOne: "1 serviço, em {date}", summaryNone: "Nenhum dia marcado.",
    daysHint: "Toque em um dia para tirar ou pôr de volta.",
    checkingAgenda: "Conferindo o que esta casa já tem…",
    existing: "Esta casa já tem serviço em {count} destes dias, por isso ficaram de fora. Toque em um para criar mesmo assim.",
    existingOne: "Esta casa já tem serviço em um destes dias, por isso ele ficou de fora. Toque nele para criar mesmo assim.",
    dayTaken: "já tem serviço",
    agendaError: "Não deu para conferir a agenda desta casa, então um serviço repetido passaria sem aviso.",
    agendaPartial: "A agenda desta casa é muito longa e não foi lida inteira. Confira se há serviços repetidos.",
    cut: "Só cabem os primeiros {count} de uma vez. Depois você pode criar mais.",
    laterHint: "Perto do fim, o app avisa para você criar mais.",
    guestHint: "Vai só no primeiro serviço.",
    noDays: "Marque pelo menos um dia.",
    create: "Criar {count} serviços", createOne: "Criar 1 serviço", creating: "Criando os serviços…",
    unchecked: "Não deu para conferir a agenda. Nada foi criado. Tente de novo.",
    changed: "A agenda mudou enquanto você estava aqui. Confira os dias e crie de novo.",
    createError: "Não deu para confirmar a criação. Tente de novo: a agenda é conferida antes, então nada se repete.",
    title: "Repetição", loading: "Lendo as outras datas…", loadError: "Não deu para ler as outras datas.",
    goesUntil: "A repetição vai até {date}.",
    endsSoon: "A repetição termina em {date}. Crie mais datas ou pare de repetir.",
    ended: "A repetição terminou em {date}. Crie mais datas ou pare de repetir.",
    stopped: "Esta repetição foi encerrada. O app não avisa mais para criar datas.",
    following: "Próximos serviços", noFollowing: "Não há outro serviço depois deste.", seeAll: "Ver todos os {count}",
    more: "Criar mais datas", again: "Repetir de novo", stop: "Parar de repetir",
    copyThis: "Os novos copiam este: horário, valores, observações e número de cleaners. A cleaner você escolhe depois.",
    copyLast: "Os novos copiam o último: horário, valores, observações e número de cleaners. A cleaner você escolhe depois.",
    created: "{count} serviços criados.", createdOne: "1 serviço criado.",
    needCleaner: "Ainda falta cleaner em {count} dos próximos serviços.", needCleanerOne: "Ainda falta cleaner em 1 dos próximos serviços.",
    assignToo: "Colocar {name} neles também", assignTooOne: "Colocar {name} nele também",
    assignTitle: "{name} nos próximos serviços", assignDays: "Dias de {name}", assignChecking: "Conferindo a agenda de {name}…",
    assignUnchecked: "Não deu para conferir a agenda de {name}. Você ainda pode escolher os dias.",
    dayOff: "indisponível", dayBusy: "tem outro serviço",
    offNote: "{name} está indisponível em {count} destes dias, por isso ficaram de fora.",
    offNoteOne: "{name} está indisponível em um destes dias, por isso ele ficou de fora.",
    busyNote: "{name} tem outro serviço em {count} destes dias. Confira os horários.",
    busyNoteOne: "{name} tem outro serviço em um destes dias. Confira o horário.",
    assignHint: "{name} recebe um aviso só, com todos.",
    assign: "Colocar {name} em {count} serviços", assignOne: "Colocar {name} em 1 serviço", assigning: "Colocando…",
    assigned: "{name} entrou em mais {count} serviços.", assignedOne: "{name} entrou em mais 1 serviço.",
    assignChanged: "Um destes serviços mudou enquanto isso. Nada foi feito. Confira os dias e tente de novo.",
    assignError: "Não deu para confirmar. Confira os serviços e tente de novo.",
    stopDays: "Serviços para excluir", stopSummary: "{count} serviços serão excluídos.", stopSummaryOne: "1 serviço será excluído.",
    stopSummaryNone: "Nenhum serviço será excluído.", stopHint: "Toque em um dia para manter o serviço.",
    stopThis: "Excluir também este, de {date}", stopNotice: "Cada cleaner escalada recebe um aviso só do cancelamento.",
    stopReason: "Por que você está excluindo?",
    stopDelete: "Excluir {count} serviços e parar", stopDeleteOne: "Excluir 1 serviço e parar", stopOnly: "Parar sem excluir", stopping: "Encerrando…",
    stopDone: "Repetição encerrada. {count} serviços excluídos.", stopDoneOne: "Repetição encerrada. 1 serviço excluído.", stopDoneNone: "Repetição encerrada. Nenhum serviço foi excluído.",
    stopChanged: "Um destes serviços mudou enquanto isso. Nada foi excluído. Confira os dias e tente de novo.",
    stopError: "Não deu para confirmar. Confira os serviços e tente de novo.",
    houseRepeats: "Repetição: {rule}",
    homeTitle: "Repetições terminando", homeHint: "Crie mais datas para nenhum cliente ficar de fora.",
    homeEnds: "Termina em {date}", homeEnded: "Terminou em {date}",
    homeOpen: "{rule}: {count} serviços sem cleaner",
    deleteOnlyThis: "Este serviço se repete e só ele será excluído. Para excluir também os próximos, use “Parar de repetir”, em Repetição.",
  },
  es: {
    repeat: "Repetir", never: "No se repite",
    WEEKLY: "Cada semana", EVERY_2_WEEKS: "Cada 2 semanas", EVERY_3_WEEKS: "Cada 3 semanas", EVERY_4_WEEKS: "Cada 4 semanas", MONTHLY: "Una vez al mes",
    weekdays: "Días de la semana", weekdayLocked: "{day}, el día del primer servicio",
    until: "Crear servicios hasta", untilOption: "{date} ({months} meses)", untilOptionOne: "{date} ({months} mes)",
    needDate: "Elige la fecha del primer servicio para ver los días.",
    days: "Días de la repetición", summary: "{count} servicios, hasta el {date}", summaryOne: "1 servicio, el {date}", summaryNone: "No hay ningún día marcado.",
    daysHint: "Toca un día para quitarlo o volver a ponerlo.",
    checkingAgenda: "Consultando lo que esta casa ya tiene…",
    existing: "Esta casa ya tiene servicio en {count} de estos días, por eso quedaron fuera. Toca uno para crearlo igual.",
    existingOne: "Esta casa ya tiene servicio en uno de estos días, por eso quedó fuera. Tócalo para crearlo igual.",
    dayTaken: "ya tiene servicio",
    agendaError: "No se pudo consultar la agenda de esta casa, así que un servicio repetido pasaría sin aviso.",
    agendaPartial: "La agenda de esta casa es muy larga y no se leyó completa. Revisa si hay servicios repetidos.",
    cut: "Solo caben los primeros {count} de una vez. Después puedes crear más.",
    laterHint: "Cerca del final, la app te avisa para crear más.",
    guestHint: "Va solo en el primer servicio.",
    noDays: "Marca al menos un día.",
    create: "Crear {count} servicios", createOne: "Crear 1 servicio", creating: "Creando los servicios…",
    unchecked: "No se pudo consultar la agenda. No se creó nada. Inténtalo de nuevo.",
    changed: "La agenda cambió mientras estabas aquí. Revisa los días y crea de nuevo.",
    createError: "No se pudo confirmar la creación. Inténtalo de nuevo: la agenda se consulta antes, así que nada se repite.",
    title: "Repetición", loading: "Leyendo las otras fechas…", loadError: "No se pudieron leer las otras fechas.",
    goesUntil: "La repetición va hasta el {date}.",
    endsSoon: "La repetición termina el {date}. Crea más fechas o deja de repetir.",
    ended: "La repetición terminó el {date}. Crea más fechas o deja de repetir.",
    stopped: "Esta repetición terminó. La app ya no avisa para crear fechas.",
    following: "Próximos servicios", noFollowing: "No hay otro servicio después de este.", seeAll: "Ver los {count}",
    more: "Crear más fechas", again: "Repetir de nuevo", stop: "Dejar de repetir",
    copyThis: "Los nuevos copian este: hora, importes, notas y número de cleaners. La cleaner la eliges después.",
    copyLast: "Los nuevos copian el último: hora, importes, notas y número de cleaners. La cleaner la eliges después.",
    created: "{count} servicios creados.", createdOne: "1 servicio creado.",
    needCleaner: "Todavía falta cleaner en {count} de los próximos servicios.", needCleanerOne: "Todavía falta cleaner en 1 de los próximos servicios.",
    assignToo: "Poner a {name} en ellos también", assignTooOne: "Poner a {name} en él también",
    assignTitle: "{name} en los próximos servicios", assignDays: "Días de {name}", assignChecking: "Consultando la agenda de {name}…",
    assignUnchecked: "No se pudo consultar la agenda de {name}. Igual puedes elegir los días.",
    dayOff: "no disponible", dayBusy: "tiene otro servicio",
    offNote: "{name} no está disponible en {count} de estos días, por eso quedaron fuera.",
    offNoteOne: "{name} no está disponible en uno de estos días, por eso quedó fuera.",
    busyNote: "{name} tiene otro servicio en {count} de estos días. Revisa las horas.",
    busyNoteOne: "{name} tiene otro servicio en uno de estos días. Revisa la hora.",
    assignHint: "{name} recibe un solo aviso, con todos.",
    assign: "Poner a {name} en {count} servicios", assignOne: "Poner a {name} en 1 servicio", assigning: "Asignando…",
    assigned: "{name} quedó en {count} servicios más.", assignedOne: "{name} quedó en 1 servicio más.",
    assignChanged: "Uno de estos servicios cambió mientras tanto. No se hizo nada. Revisa los días e inténtalo de nuevo.",
    assignError: "No se pudo confirmar. Revisa los servicios e inténtalo de nuevo.",
    stopDays: "Servicios para eliminar", stopSummary: "Se eliminarán {count} servicios.", stopSummaryOne: "Se eliminará 1 servicio.",
    stopSummaryNone: "No se eliminará ningún servicio.", stopHint: "Toca un día para conservar el servicio.",
    stopThis: "Eliminar también este, del {date}", stopNotice: "Cada cleaner asignada recibe un solo aviso de la cancelación.",
    stopReason: "¿Por qué los eliminas?",
    stopDelete: "Eliminar {count} servicios y parar", stopDeleteOne: "Eliminar 1 servicio y parar", stopOnly: "Parar sin eliminar", stopping: "Terminando…",
    stopDone: "Repetición terminada. {count} servicios eliminados.", stopDoneOne: "Repetición terminada. 1 servicio eliminado.", stopDoneNone: "Repetición terminada. No se eliminó ningún servicio.",
    stopChanged: "Uno de estos servicios cambió mientras tanto. No se eliminó nada. Revisa los días e inténtalo de nuevo.",
    stopError: "No se pudo confirmar. Revisa los servicios e inténtalo de nuevo.",
    houseRepeats: "Repetición: {rule}",
    homeTitle: "Repeticiones por terminar", homeHint: "Crea más fechas para que ningún cliente quede fuera.",
    homeEnds: "Termina el {date}", homeEnded: "Terminó el {date}",
    homeOpen: "{rule}: {count} servicios sin cleaner",
    deleteOnlyThis: "Este servicio se repite y solo este se eliminará. Para eliminar también los próximos, usa “Dejar de repetir”, en Repetición.",
  },
};

export const repeatLanguages = messages;

/** `count` picks the singular when there is one: "Criar 1 serviço", "Criar 9 serviços". */
export function repeatMessage(language, key, values = {}) {
  const texts = messages[language] || messages.en;
  const text = (values.count === 1 && texts[`${key}One`]) || texts[key];
  // "28 de dez." already ends the sentence.
  return text.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? "")).replace("..", ".");
}

const locales = { en: "en-US", pt: "pt-BR", es: "es-ES" };
const localeOf = (language) => locales[language] ?? locales.en;
const isFeminine = (weekday) => weekday >= 1 && weekday <= 5; // "terça-feira", but "sábado" and "domingo"

/** 0 is Sunday. January 3, 2027 was one. */
export function weekdayName(weekday, language, width = "long") {
  return new Intl.DateTimeFormat(localeOf(language), { weekday: width, timeZone: "UTC" })
    .format(new Date(Date.UTC(2027, 0, 3 + weekday))).replace(/\.$/, "");
}

/** "5 de jan. e 12 de jan." */
export function joinWords(words, language) {
  return new Intl.ListFormat(localeOf(language)).format(words).replace(/, and /, " and ");
}

const monthWeek = {
  en: (weekday, week, day) => `${{ 1: "1st", 2: "2nd", 3: "3rd", 4: "4th" }[week] ?? "last"} ${day}`,
  pt: (weekday, week, day) => {
    if (week === -1) return `${isFeminine(weekday) ? "última" : "último"} ${day}`;
    return `${week}${isFeminine(weekday) ? "ª" : "º"} ${day}`;
  },
  es: (weekday, week, day) => `${week === -1 ? "último" : week === 1 || week === 3 ? `${week}.er` : `${week}.º`} ${day}`,
};

function everyWeek(weekday, language) {
  const day = weekdayName(weekday, language);
  if (language === "pt") return `${isFeminine(weekday) ? "Toda" : "Todo"} ${day}`;
  if (language === "es") return `Todos los ${day.replace(/o$/, "os")}`;
  return `Every ${day}`;
}

/** The rule in words: "Toda terça-feira", "A cada 2 semanas · ter e sex", "Uma vez por mês · 2ª terça-feira". */
export function repeatLabel({ frequency, weekdays, weekOfMonth }, language) {
  const known = messages[language] ? language : "en";
  const [weekday] = weekdays;
  if (frequency === "WEEKLY" && weekdays.length === 1) return everyWeek(weekday, known);
  const days = frequency === "MONTHLY" ? monthWeek[known](weekday, weekOfMonth, weekdayName(weekday, known))
    : weekdays.length === 1 ? weekdayName(weekday, known)
      : joinWords(weekdays.map((day) => weekdayName(day, known, "short")), known);
  return `${messages[known][frequency]} · ${days}`;
}

/** "Janeiro de 2027". The year appears only when it is not this one. */
export function monthTitle(date, today, language) {
  const title = new Intl.DateTimeFormat(localeOf(language), {
    month: "long", timeZone: "UTC", ...(date.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  }).format(new Date(`${date}T00:00:00Z`));
  return title.charAt(0).toLocaleUpperCase(localeOf(language)) + title.slice(1);
}

/** One line for each repetition among these services: "Repetição: toda terça-feira". */
export function repeatLines(jobs, language) {
  const rules = new Map(jobs.map((job) => normalizeRepeat(job.repeat)).filter(Boolean).map((rule) => [rule.seriesId, rule]));
  return [...rules.values()].map((rule) => {
    const label = repeatLabel(rule, language);
    return repeatMessage(language, "houseRepeats", { rule: label.charAt(0).toLocaleLowerCase(localeOf(language)) + label.slice(1) });
  });
}
