import { formatPrice } from "../../lib/presentation.js";

const messages = {
  en: {
    offerEstimate: "Estimate based on the planned team size",
    firstSlotExtra: "+{amount} if you get the first spot",
    reportHours: "You report your hours at the end.",
    copyBeforeWhatsApp: "Copy the offer message, then open WhatsApp and paste it into the chat.",
    title: "Prices by service type", client: "Client price", cleaner: "Cleaner pay",
    cleanerHouseAmount: "Total cleaner pay for the house, split across the team", cleanerHourlyRate: "Hourly rate per cleaner",
    clientHourlyRate: "Hourly client rate", houseSummary: "{value} for the house", cleanerHourlySummary: "{value} per cleaner",
    splitRule: "Fixed cleaner pay is split across the team. A rate set for a specific team size applies to each cleaner.",
    teamHourlyRate: "Hourly rate per cleaner for this team size",
    mode: "Pricing", amount: "Amount", fixed: "Fixed", hourly: "Hourly", perHour: "{value} per hour",
    usualHourlyRate: "{value} is usually the hourly rate.", useHourly: "Change to hourly",
    notSet: "Not set", edit: "Edit prices", close: "Close editor", teamRates: "Override pay by team size",
    teamSize: "Team size", teamAmount: "Amount per cleaner", teamSummary: "Team of {count}: {value} each",
    noPrices: "This property has no prices yet.", noPriceFor: "No price set: {types}.",
    defaults: "The Standard type uses the default prices when its row is empty.",
    invalid: "Enter a valid amount with up to two decimal places (maximum $100,000).",
    baseRequired: "Enter the base cleaner pay when setting pay by team size.",
  },
  pt: {
    offerEstimate: "Estimativa com base no tamanho previsto da equipe",
    firstSlotExtra: "+{amount} se a primeira vaga for sua",
    reportHours: "Você informa suas horas no final do serviço.",
    copyBeforeWhatsApp: "Copie a mensagem da oferta, abra o WhatsApp e cole na conversa.",
    title: "Preços por tipo de serviço", client: "Preço do cliente", cleaner: "Pagamento das cleaners",
    cleanerHouseAmount: "Pagamento total da casa, dividido entre as cleaners", cleanerHourlyRate: "Valor por hora de cada cleaner",
    clientHourlyRate: "Preço por hora para o cliente", houseSummary: "{value} pela casa", cleanerHourlySummary: "{value} por cleaner",
    splitRule: "O pagamento fixo da casa é dividido entre as cleaners. Se houver um valor para o tamanho da equipe, cada cleaner recebe esse valor.",
    teamHourlyRate: "Valor por hora de cada cleaner nesta equipe",
    mode: "Tipo de valor", amount: "Valor", fixed: "Fixo", hourly: "Por hora", perHour: "{value} por hora",
    usualHourlyRate: "{value} costuma ser o valor por hora.", useHourly: "Mudar para por hora",
    notSet: "Não definido", edit: "Editar preços", close: "Fechar edição", teamRates: "Definir pagamento específico por tamanho da equipe",
    teamSize: "Tamanho da equipe", teamAmount: "Valor por cleaner", teamSummary: "Equipe de {count}: {value} para cada uma",
    noPrices: "Esta propriedade ainda não tem preços.", noPriceFor: "Sem preço definido: {types}.",
    defaults: "O serviço padrão usa os preços padrão quando a linha está vazia.",
    invalid: "Informe um valor válido, com até duas casas decimais (máximo de $100,000).",
    baseRequired: "Informe o pagamento base para definir valores por tamanho da equipe.",
  },
  es: {
    offerEstimate: "Estimación según el tamaño previsto del equipo",
    firstSlotExtra: "+{amount} si te asignan el primer cupo",
    reportHours: "Al terminar el servicio, indicas las horas trabajadas.",
    copyBeforeWhatsApp: "Copia el mensaje de la oferta, abre WhatsApp y pégalo en el chat.",
    title: "Precios por tipo de servicio", client: "Precio al cliente", cleaner: "Pago a las cleaners",
    cleanerHouseAmount: "Pago total de la casa, repartido entre las cleaners", cleanerHourlyRate: "Tarifa por hora de cada cleaner",
    clientHourlyRate: "Precio por hora para el cliente", houseSummary: "{value} por la casa", cleanerHourlySummary: "{value} por cleaner",
    splitRule: "El pago fijo de la casa se reparte entre las cleaners. Si hay una tarifa para ese tamaño de equipo, cada cleaner recibe esa tarifa.",
    teamHourlyRate: "Tarifa por hora de cada cleaner de este equipo",
    mode: "Modalidad", amount: "Importe", fixed: "Fijo", hourly: "Por hora", perHour: "{value} por hora",
    usualHourlyRate: "{value} suele ser el valor por hora.", useHourly: "Cambiar a por hora",
    notSet: "Sin definir", edit: "Editar precios", close: "Cerrar editor", teamRates: "Definir un pago específico por tamaño del equipo",
    teamSize: "Tamaño del equipo", teamAmount: "Importe por cleaner", teamSummary: "Equipo de {count}: {value} para cada una",
    noPrices: "Esta propiedad aún no tiene precios.", noPriceFor: "Sin precio definido: {types}.",
    defaults: "El servicio estándar usa los precios predeterminados cuando su fila está vacía.",
    invalid: "Ingresa un importe válido, con hasta dos decimales (máximo de $100,000).",
    baseRequired: "Ingresa el pago base para definir importes por tamaño del equipo.",
  },
};

export function pricingMessage(language, key, values = {}) {
  return (messages[language] || messages.en)[key].replace(/\{(\w+)\}/g, (_, field) => values[field]);
}

export function offerPayNote(offer, language, format = (amount) => formatPrice(amount)) {
  const cents = offer.offeredFirstSlotExtraCents;
  if (offer.offeredPay || !Number.isFinite(offer.offeredCompensation)) return "";
  const extra = Number.isSafeInteger(cents) && cents > 0 && pricingMessage(language, "firstSlotExtra", { amount: format(cents / 100) });
  const estimate = offer.offeredPayEstimated === true && pricingMessage(language, "offerEstimate");
  return [extra, estimate].filter(Boolean).join(" · ");
}

export function formatPricingRate(rate, language, translate) {
  if (rate.state !== "ready") return pricingMessage(language, "notSet");
  const hourly = rate.mode === "HOURLY";
  const value = formatPrice((hourly ? rate.rateCents : rate.amountCents) / 100, translate);
  return hourly ? pricingMessage(language, "perHour", { value }) : value;
}

/** The cleaner side says what the amount covers: the whole house, or each cleaner. */
export function formatCleanerRate(rate, language, translate) {
  const value = formatPricingRate(rate, language, translate);
  if (rate.state !== "ready") return value;
  return pricingMessage(language, rate.mode === "FIXED" ? "houseSummary" : "cleanerHourlySummary", { value });
}
