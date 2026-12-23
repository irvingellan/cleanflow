import { addDays, findDates } from "./scheduleDates.js";
import { findTimes } from "./scheduleTimes.js";
import { blank, blankAll, foldText, scan } from "./scheduleTextScan.js";

const codeWords = "codes?|cod|codigos?|senhas?|pin|password|passcode|lock\\s*box|key\\s*box|gate|portao|wi-?fi|clave|contrasena";
// Contact details, amounts and access codes are never part of a schedule.
const privateDetails = [
  /\bhttps?:\/\/\S+|\bwww\.\S+|\S+@\S+\.\S+/g,
  /(?:\+\d{1,3}[\s.-]*)?\(?\b\d{3}\)?[\s.-]*\d{3}[\s.-]\d{4}\b|\b\d{10,13}\b/g,
  /(?:us\$|r\$|\$|€|£)\s*\d(?:[\d.,]*\d)?|\b\d(?:[\d.,]*\d)?\s*(?:dolares|dollars?|usd|reais|euros?|bucks|pesos)\b/g,
  new RegExp(`\\b(?:${codeWords})\\b(?:\\s+(?:de|da|do|del|la|el|the|of|for|puerta|porta|door|front|fechadura|lock|entrada|garage|garagem|caixa|box|novo|nova|new|number|numero))*\\s*(?:is|e|eh|es|:|=|-)?\\s*[\\d#*]{3,}`, "g"),
];

const serviceTypes = [
  ["POST_CONSTRUCTION", /\b(?:post|pos)[\s-]*(?:construction|construcao|construccion|obra)\b|\bobra\b/g],
  ["MOVE_IN_OUT", /\bmove[\s-]*(?:in|out)(?:\s*\/\s*(?:move[\s-]*)?(?:in|out))?\b|\bmudanca\b|\bmudanza\b/g],
  ["DEEP_CLEANING", /\bdeep(?:[\s-]*clean(?:ing)?)?\b|\b(?:faxina|limpeza|limpieza)\s+(?:pesada|profunda|a\s+fondo)\b/g],
  ["AIRBNB_TOUCH_UP", /\btouch[\s-]*up\b|\bretoque\b/g],
  ["STANDARD", /\b(?:standard|regular|turn\s*-?\s*over|padrao|estandar|troca\s+de\s+hospedes)\b/g],
];
const numberWords = { um: 1, uma: 1, one: 1, una: 1, dois: 2, duas: 2, two: 2, dos: 2, tres: 3, three: 3, quatro: 4, four: 4, cuatro: 4 };
const cleanerCount = /\b(\d{1,2}|um|uma|one|una|dois|duas|two|dos|tres|three|quatro|four|cuatro)\s*(?:x\s*)?(?:cleaners?|faxineiras?|limpadoras?|limpiadoras?|profissionais|meninas?|girls|chicas)\b/g;
const guest = /\b(?:(?:guest|hospede|huesped|travell?er|viajante|viajero)(?:\s+name)?(\s*[:=-])?|(?:familia|family))\s*([a-z][a-z'. -]{1,80})/g;

const linens = "lenc\\w*|sabanas?|roupas?|ropa|toalhas?|toallas?|sheets?|linens?|towels?|beds?|camas?|cod\\w*|senhas?|locks?|fechaduras?|lampadas?|hospedes?|batter\\w*";
// Creating a service from these messages could be the opposite of what was asked.
const intents = [
  ["cancels", new RegExp([
    "\\bcancel\\w*", "\\bdesmarc\\w*", "\\bsuspen[ds]\\w*", "\\bskip\\b",
    "\\bnao\\s+(?:\\w+\\s+)?precis\\w*(?=\\s*(?:[.,;!?)]|$)|\\s+(?:mais|(?:(?:ir|vir|de|da|fazer|a|agendar|marcar|mandar|nenhuma)\\s+)*(?:limp\\w*|faxina|ir|vir))\\b)",
    "\\bno\\s+need\\b(?!\\s+to\\s+(?:bring|change|buy|wash))", "\\b(?:don'?t|do\\s+not|won'?t|no\\s+longer)\\s+need\\b", "\\bno\\s+cleaning\\b", "\\bsem\\s+(?:limpeza|faxina)\\b",
    "\\bno\\s+(?:\\w+\\s+)?neces\\w+", "\\bno\\s+hace\\s+falta\\b",
  ].join("|"))],
  ["moves", new RegExp([
    "\\b(?:mudar|mudou|mudamos|mude|mudei|muda)\\b", "\\b(?:remarc|reagend|resched|reprogram|postpon|adiad|antecip)\\w*", "\\badi(?:ar|amos|ei|ou|e)\\b",
    "\\bmov(?:e|er|ed|ing)\\b(?![\\s-]*(?:in|out)\\b)", `\\bchang(?:e|ed|ing)\\b(?!\\s+(?:the\\s+|of\\s+)?(?:${linens}))`,
    `\\btroc(?:ar|a|ou|amos|ue)\\b(?!\\s+(?:de\\s+|os\\s+|as\\s+|o\\s+|a\\s+|toda\\s+a\\s+)?(?:${linens}))`, `\\bcambi(?:ar|amos|ada|ado|e)\\b(?!\\s+(?:de\\s+|las\\s+|los\\s+|el\\s+)?(?:${linens}))`,
    "\\b(?:em\\s+vez\\s+d[eo]|ao\\s+inves\\s+de|instead\\s+of|en\\s+vez\\s+de|en\\s+lugar\\s+de)\\b",
  ].join("|"))],
];

intents.push(["corrects", /\b(?:ops|oops|errei|errado|errada|confundi|desculpa|corrig\w*|correc\w*|na\s+verdade|sorry|wrong|mistake|actually|scratch\s+that|perdon|me\s+equivoque|en\s+realidad)\b/]);

// A payment, another visit, a price question or a cleaning already done also name a house and a day.
intents.push(["unsure", new RegExp([
  "\\b(?:comprovante|pagamentos?|payments?|invoices?|receipts?|recibos?|faturas?|facturas?|orcamentos?|quotes?|presupuestos?)\\b",
  "\\b(?:encanador|plumber|plomero|eletricista|electrician|electricista|pintor(?:es)?|painters?|handyman|piscineiro|pool\\s+(?:guy|service|clean\\w*)|jardineiro|gardener|landscap\\w*|exterminator|dedetiz\\w*|pest\\s+control)\\b",
  "\\b(?:manutencao|mantenimiento|maintenance(?!\\s+clean)|vistoria|inspecao|inspection|inspeccion|reuniao|meeting|reunion|entregas?|delivery)\\b",
  "\\b(?:quanto|cuanto)\\s+(?:fica|custa|cuesta|sai|sale|cobra\\w*|seria|e|es)\\b|\\bhow\\s+much\\b",
  "\\b(?:agradec\\w*|obrigad[oa]|gracias|thanks?(?:\\s+you)?)\\s+(?:\\w+\\s+)?(?:pel[ao]|por\\s+(?:la|el)|for\\s+(?:the|your))\\s+(?:limpeza|limpieza|faxina|servico|servicio|trabalho|trabajo|clean\\w*|work|job)\\b",
  "\\bficou\\b|\\blooked\\s+(?:great|amazing|perfect)\\b|\\bquedo\\s+(?:perfect\\w*|excelente|muy\\s+bien)\\b",
  "\\ba\\s+partir\\s+d[eo]l?\\s+(?:hoje|hoy|amanha|manana|segunda|lunes|terca|martes|quarta|miercoles|quinta|jueves|sexta|viernes|sabado|domingo|dia)\\b|\\b(?:effective|as\\s+of)\\b|\\bstarting\\s+(?:today|tomorrow|on|mon|tue|wed|thu|fri|sat|sun)",
].join("|"))]);

const nextWeek = /\b(?:semana\s+que\s+(?:vem|viene)|(?:proxima|seguinte)\s+semana|next\s+week)\b/;
const weekOf = /\b(?:semana|week)\s+(?:de|del|do|of|from|starting)\b/;
const endLabel = /^\W*(?:ends?|fim|fin|termino|termina)\s*:/;
// "Status: booked", "Guest: Ana": more about the same cleaning, never the name of a house.
const detailLabel = /^\W*(?:status|tipo|type|service|servicos?|servicio|guests?|hospedes?|huesped(?:es)?|travell?ers?|viajantes?|viajeros?|phone|tel|telefone|telefono|nights|noites|noches|notes?|notas?|obs|valor|price|preco|precio|total|fee|rate|cleaners?|team|equipe|from|to|de|para|subject|assunto|asunto|ref|confirmation|code|codigo|senha)(?:\s+\w+)?\s*:/;

// Android copies messages without the year.
const chatHeading = /^\s*\[(?:(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?\s?m\.?)?|\d{1,2}:\d{2}(?:\s*[ap]\.?\s?m\.?)?,\s*(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?)\]\s*(?:[^:]{1,40}:)?/;
const exportHeading = /^\s*(\d{1,2})[/.](\d{1,2})[/.](\d{2,4}),?\s+\d{1,2}:\d{2}(?:\s*[ap]\.?\s?m\.?)?\s+-\s+([^:]{1,40}):/;

const greeting = /\b(?:oi|ola|hi|hello|hola|hey|bom\s+dia|boa\s+tarde|boa\s+noite|buen\w*|good\s+\w+|obrigad[oa]s?|thanks?|thank|gracias|valeu|bjs?|beijos?|abracos?|feliz|merry|happy|tudo\s+(?:bem|certo|sim)|please|por\s+favor|favor|porfa|confirm\w*)\b/;
const aboutCleaning = /\b(?:limp\w*|clean\w*|faxina\w*|check\s*-?\s*outs?|turn\s*-?\s*overs?|saidas?|salidas?)\b/;
const sentence = /\b(?:me|te|se|eu|voces?|vcs?|nos|que|nao|i|you|we|us|if|not|is|are|will|vou|vamos|estou|esta|liga|ligo|call|let|avis\w*|aguard\w*)\b/;
const request = /\b(?:precis\w*|necesit\w*|needs?|schedule|agend\w*|book|encaix\w*|(?:can|could)\s+you\s+(?:do|fit|squeeze|come|send)|(?:consegue\w*|podem?|da\s+p(?:a)?ra|puede[ns]?)\s+(?:fazer|ir|vir|mandar|hacer|venir))\b/;
const arrives = /\b(?:entra[mn]?|entrando|chega[mn]?|chegando|llegan?|viene[n]?|vem|arriv(?:e|es|ing)|coming)\s+(?:(?!sai|sale|leav|limp|clean|faxina|check)[a-z]+\s+){0,3}$/;
const movedTo = /^\W*(?:para|pra|to)\s+(?:(?:o|a|el|the)\s+)?(?:dia\s+)?\W*$/;

// In a sentence the request has to reach the house: "limpeza na ~", "~ needs cleaning", "can you do ~".
// "~" stands for a house, "@" for a day and "^" for a type or a team that was already read.
const cleaningWords = "limp[a-z]*|faxina[a-z]*|clean[a-z]*|turn\\s*-?\\s*overs?|check\\s*-?\\s*outs?|saidas?|salidas?|sai|saem|salen?|leav(?:e|es|ing)|reserv(?:a|as|ation|ations)|bookings?|\\^";
const askingWords = "precis[a-z]*|necesit[a-z]*|needs?|dar|da\\s+uma\\s+geral|put|schedul[a-z]*|agend[a-z]*|marca(?:r|mos|do|da)?|book|encaix[a-z]*|fit|squeeze|faz|fazer|hacer|do|send|mand(?:a|ar|e|em)|envia[r]?|inclu[a-z]*|add|adicion[a-z]*|coloc[a-z]*";
const linkingWords = "[nd]?[ao]s?|de|del|em|en|um|uma|una?|el|los|las|the|at|of|for|in|on|to|be|ser|para|pra|pro|por|e|y|and|com|con|with|tambem|tambien|also|casa|house|home|unit|unidade|property|apartment|apartamento|apto?|someone|somebody|alguem|alguien|gente|people|team|equipe|equipo|completa|completo|geral|general|outra|otra|another|nova|new|so|mais|more|vai|va|will";
const reach = `(?:[\\s,:()>/-]|\\b(?:${linkingWords})\\b)*`;
const asksFor = (mark, words) => new RegExp(`(?:^|[^a-z])(?:${words})(?![a-z])${reach}${mark}|${mark}${reach}(?:(?:${askingWords})(?![a-z])${reach})?(?:${cleaningWords})(?![a-z])`);
const asksForHouse = asksFor("~", `${cleaningWords}|${askingWords}`);
const asksForDay = asksFor("@", cleaningWords);
const leaves = /\b(?:check\s*-?\s*out|out|sai|saem|saida|sale|salen|salida|leav(?:e|es|ing)|depart\w*)\b/;
const nextOne = /\bque\s+(?:vem|viene)\b/g;
const loneHour = /^\s+(?:[1-9]|1[0-2])(?=\s*(?:$|[-,;)|]|\.(?:\s|$)|(?:to|a|as|ate|until|till|hasta)\s+(?:as\s+)?\d))/;
const homeWord = /\b(?:casa|house|home|place|apto?|loft|apartment|apartamento|imovel)\b/;
// Words that say nothing about which house it is.
const quietWords = new Set((
  "the and for com para por que dos das del los las con uma una day dia dias data datas date dates fecha fechas hora horas time start inicio inicia check checkout checkouts checkin checkins "
  + "out in saida saidas salida salidas entrada entradas limpeza limpezas cleaning cleanings clean cleans limpar limpiar limpieza limpiezas faxina faxinas servico servicos service services servicio servicios "
  + "confirmado confirmada confirmed confirmar confirm yes sim please favor obrigada obrigado thanks thank you gracias tambem also from until ate between entre guest guests hospede hospedes huesped huespedes "
  + "nights night noites noite noches noche cleaner cleaners house houses casa casas home preciso precisa precisamos precisando necesito necesitamos need needs want quero queria gostaria would like pode poderia podem "
  + "can could puedes podrias agendar agenda agendado agendada schedule scheduled book booked booking bookings marcar marcado reserva reservas reservation reservations stay stays estadia estancia "
  + "another outra outro otra otro mais more again depois then later after before antes next proximo proxima seguinte following same mesma mesmo both ambos ambas late early tarde cedo manha morning afternoon "
  + "january february march april may june july august september october november december janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro "
  + "enero febrero marzo mayo junio julio septiembre octubre noviembre diciembre semana week mes month segue seguem lista list plan here aqui tem temos vai ser sera the this esta este essa esse pro pra pros pras fazer hacer tem que sem com sin with without "
  + "entra entram entran chega chegam chegada llega llegan llegada arrival arrive arrives arriving sai saem sale leave leaves leaving departure "
  + "first second third primeiro primeira segundo segunda terceiro window janela aprox about tbd vazio empty livre "
  + "listing property properties propiedad propriedade imovel inmueble unidade unit local location endereco address direccion anuncio rental name nome nombre title titulo summary resumo "
  + "vem viene vienen horario horarios definido definida definir ainda todavia anytime whenever quando cuando siguiente prox pesada profunda basica completa completo geral general "
  + "event evento starts begins ends status tipo type phone telefone telefono subject assunto asunto persons people pessoas personas"
).split(" "));

const isStrong = (word) => !quietWords.has(word) && !/^(?:confirm|agend|limp|clean)/.test(word);
export const strongWordsOf = (folded) => (folded.match(/[a-z]{3,}/g) ?? []).filter(isStrong);

/** Lower case without accents; the cells of a copied table stay apart. */
export const foldLine = (text) => foldText(text).replace(/\t/g, "|");
export const withoutPrivateDetails = (folded) => blankAll(folded, privateDetails);

/** The day a pasted message was sent: "tomorrow" counts from it. */
function sentOn(first, second, year, today) {
  const thisYear = Number(today.slice(0, 4));
  const years = !year ? [thisYear, thisYear - 1] : [year.length === 2 ? `20${year}` : year];
  const candidates = years.flatMap((written) => [[first, second], [second, first]].map(([month, day]) => `${written}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`))
    .filter((iso) => !Number.isNaN(Date.parse(iso)) && addDays(iso, 0) === iso && iso <= today);
  return candidates.sort().at(-1) ?? today;
}

export function withoutChatHeading(folded, matcher, today) {
  const bracketed = folded.match(chatHeading);
  const exported = bracketed ? null : folded.match(exportHeading);
  // "28/12/2026 11:00 - Casa Verde: ..." is a service, not a message from someone called Casa Verde.
  const heading = bracketed ?? (exported && !matcher.find(exported[4]).some(({ isGuess }) => !isGuess) ? exported : null);
  if (!heading) return { folded, base: null };
  const parts = heading.slice(1).filter((part) => /^\d+$/.test(part ?? ""));
  return { folded: blank(folded, 0, heading[0].length), base: sentOn(parts[0], parts[1], parts[2], today) };
}

/** The Sunday before the week a text talks about: its weekdays are the ones after that day. */
const beforeNextWeek = (day) => addDays(day, (7 - new Date(`${day}T00:00:00Z`).getUTCDay()) % 7);

const trimmed = (text) => text.replace(/\s+/g, " ").replace(/^[\s,;:|./()-]+|[\s,;:|./()-]+$/g, "")
  .replace(/^(?:(?:limpar|limpiar|limpeza|limpieza|faxina|clean(?:ing)?|checkout|then|depois|luego)\s+(?:(?:d[aeo]|of|the|at|na|no|en)\s+)?)+/i, "")
  .replace(/^(?:e|and|y|a|o|na|no|en|at|el|la)\s+/i, "").replace(/\s+(?:as|às|at|e|and|y|dia|on|el|na|no|para|for|-)$/i, "").slice(0, 60);

/**
 * Tells whether the words around a position are a cleaning to book. A list line has house, day and hour with
 * only names beside them, and any remark after a dash, a comma or a parenthesis. A sentence has to ask for the
 * house, and a copied row is always a list. Anything else may be about another visit, so it waits for the manager.
 */
function clearSentences(rest, source, { houses, dates, times, cleanings }) {
  const marked = [[houses, "~"], [dates, "@"], [cleanings, "^"]].reduce((text, [items, mark]) => (
    items.reduce((current, { index }) => `${current.slice(0, index)}${mark}${current.slice(index + 1)}`, text)
  ), rest);
  const known = [...houses, ...dates, ...times].map(({ end }) => end);
  const sentences = [];
  let start = 0;
  for (const { index, 0: mark } of [...marked.matchAll(/[.!?;]+(?=\s|$)/g), { index: marked.length, 0: "" }]) {
    const words = marked.slice(start, index);
    const listEnd = Math.max(0, ...known.filter((end) => end > start && end <= index).map((end) => end - start));
    const strong = [...words.matchAll(/[a-z]{3,}/g)].filter(([word]) => isStrong(word));
    const hasRemark = /^\s*(?:$|[-,(:)/])/.test(words.slice(listEnd)) || strong.filter(({ index: at }) => at >= listEnd).length < 3;
    // The first word of a sentence is always capitalized: it is a name only beside another one.
    const isName = ({ index: at, 0: word }) => /^\p{Lu}/u.test(source.slice(start + at))
      && (/[a-z~@]/.test(words.slice(0, at)) || /^\s\p{Lu}/u.test(source.slice(start + at + word.length)));
    const isList = strong.every((word) => (word.index >= listEnd && hasRemark) || isName(word));
    sentences.push({ end: index + mark.length, isList, isBare: !strong.length || homeWord.test(words), hasHouse: asksForHouse.test(words),
      hasDay: asksForDay.test(words) || dates.some(({ isDeparture, index: at }) => isDeparture && at >= start && at < index),
    });
    start = index + mark.length;
  }
  return (position, isClient = false) => {
    const { isList, isBare, hasHouse, hasDay } = sentences.find(({ end }) => position < end) ?? sentences.at(-1);
    return { isClear: rest.includes("|") || hasHouse || hasDay || (isList && (!isClient || isBare)), isAsked: hasDay };
  };
}

/** Everything one line says: houses, dates, times, type, team, guest, and the words nobody understood. */
export function readLine(raw, { matcher, today, order, base }) {
  const source = raw.normalize("NFC").replace(/^[\s>*•·-]+/, "").trimEnd();
  const heading = withoutChatHeading(foldLine(source), matcher, today);
  const spoken = withoutPrivateDetails(heading.folded);
  let rest = spoken;
  const hide = (items) => { for (const { index, end } of items) rest = blank(rest, index, end); return items; };
  const exact = hide(matcher.findExact(rest));
  const isNextWeek = nextWeek.test(spoken);
  const dates = hide(findDates(rest, { today, base: isNextWeek ? beforeNextWeek(base) : base, order }))
    .map((date) => (!date.stayFrom && arrives.test(spoken.slice(0, date.index).replace(nextOne, " ")) ? { ...date, notes: [...new Set([...date.notes, "arrival"])] } : date))
    .map((date) => ({ ...date, isDeparture: Boolean(date.stayFrom) && leaves.test(spoken.slice(date.index, date.end)) }));
  // "Friday 11", "sabado 3 a 5": right after a day told by its name, a lone number is the hour.
  for (const { index, end } of dates) {
    if (!/\d/.test(spoken.slice(index, end)) && loneHour.test(rest.slice(end))) rest = `${rest.slice(0, end)}@${rest.slice(end + 1)}`;
  }
  const guests = [];
  rest = scan(rest, guest, (match) => {
    const index = match.index + match[0].length - match[2].length;
    const written = source.slice(index, index + match[2].length).split(/\s-\s|\s{2,}/)[0];
    // Without a colon only a capitalized name counts: "guest Sam", not "guest wants".
    const name = match[1] ? written.trim() : written.match(/^\p{Lu}[\p{L}'.]*(?:\s+\p{Lu}[\p{L}'.]*)*/u)?.[0];
    if (!name) return null;
    guests.push(name);
    return { index: match.index, end: match[1] ? match.index + match[0].length : index + name.length };
  });
  const types = [];
  for (const [value, pattern] of serviceTypes) {
    rest = scan(rest, pattern, (match) => { const span = { index: match.index, end: match.index + match[0].length, value }; types.push(span); return span; });
  }
  const counts = [];
  rest = scan(rest, cleanerCount, (match) => {
    const value = numberWords[match[1]] ?? Number(match[1]);
    const span = { index: match.index, end: match.index + match[0].length, value };
    if (value >= 1 && value <= 10) counts.push(span);
    return span;
  });
  const times = hide(findTimes(rest)).map((entry) => ({ ...entry, value: entry.time }));
  const written = exact.reduce((current, { index, end }) => `${current.slice(0, index)}${spoken.slice(index, end)}${current.slice(end)}`, rest);
  // A client's first name points to a house only when little else is said.
  const houses = hide(matcher.find(written).filter((house) => (!house.isGuess || !exact.length || exact.some(({ index }) => index === house.index)) && !(house.isClient && strongWordsOf(rest).length > house.wordCount && !homeWord.test(spoken.slice(Math.max(0, house.index - 10), house.index)))))
    .map((house) => ({ ...house, text: trimmed(source.slice(house.index, house.end)) }));

  // The title of a week, not a cleaning. The weekdays below it belong to that week.
  const week = houses.length ? null : dates.find(({ stayFrom }) => stayFrom && /\b(?:semana|week)\b/.test(spoken))?.stayFrom ?? (weekOf.test(spoken) && dates.length === 1 ? dates[0].date : null);
  const weekBase = week ? addDays(week, -1) : isNextWeek && !houses.length && !dates.length ? beforeNextWeek(base) : null;

  const isMoved = dates.some(({ index }, place) => place > 0 && movedTo.test(rest.slice(dates[place - 1].end, index)));
  const lookAt = clearSentences(rest, source, { houses, dates, times, cleanings: [...counts, ...types.filter(({ value }) => value !== "POST_CONSTRUCTION")] });

  /** The words between two positions that no rule understood; they may name a house that is not registered. */
  const unknownIn = (start, end) => {
    const folded = rest.slice(start, end);
    const words = strongWordsOf(folded);
    const text = trimmed([...folded].map((character, offset) => (character === " " ? " " : source[start + offset] ?? "")).join(""));
    return { words, text, isBrief: text.split(" ").length <= 4 && !/[()]/.test(folded) && !sentence.test(foldText(text)), isNamed: /^\p{Lu}[\p{L}']*$|(?:^|\s)\p{Lu}[\p{L}']*\s+(?:d[aeo]l?\s+)?\p{Lu}/u.test(text) };
  };
  // In a copied row only the first unknown cell can be the house; the others are more columns.
  const cells = [...rest.matchAll(/[^|]+/g)];
  const isRowOfCells = cells.length > 1;
  const cell = isRowOfCells && cells.find(({ 0: text }) => strongWordsOf(text).length);
  const all = cell ? unknownIn(cell.index, cell.index + cell[0].length) : unknownIn(0, rest.length);
  return {
    source: source.replace(/\s*\t\s*/g, " · "), rest, times, counts,
    houses: houses.map((house) => ({ ...house, ...lookAt(house.index, house.isClient) })),
    dates: dates.map((date) => ({ ...date, ...lookAt(date.index) })),
    types: types.sort((first, second) => first.index - second.index), guestName: guests[0] ?? "",
    strongWords: all.words, houseText: all.text, unknownIn, isRowOfCells,
    isNamed: all.isNamed, isBrief: all.isBrief, isGreeting: greeting.test(spoken), isAboutCleaning: aboutCleaning.test(spoken) || (times.length > 0 && request.test(spoken)), endsWithColon: /:\s*$/.test(source),
    weekBase, isEnd: !houses.length && endLabel.test(spoken), isDetail: detailLabel.test(spoken),
    isStay: dates.some(({ notes }) => notes.includes("stay") || notes.includes("arrival")) || /\b(?:check\s*-?\s*(?:in|out)|saida|salida|entrada)\b/.test(spoken),
    hasDeparture: /\b(?:check\s*-?\s*out|saida|salida|out)\b/.test(spoken),
    intents: [...intents.filter(([, pattern]) => pattern.test(spoken)).map(([name]) => name), ...(isMoved ? ["moves"] : [])],
  };
}
