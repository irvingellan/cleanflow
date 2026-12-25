// Feature strings follow the active application locale.
const messages = {
  en: {
    attentionOne: "1 job needs attention in this selection.",
    oneUnknownPayout: "Payment is not confirmed for 1 job.",
    marginDefinition: "Gross margin is what stays with the company: what you charge clients minus cleaner pay for the same jobs, before other expenses and whether or not the client has paid.",
    moneyIssue: "1 job with incomplete amounts",
    moneyIssues: "{count} jobs with incomplete amounts",
    marginPending: "The totals stay incomplete until these amounts are filled in.",
    openService: "Open job",
    openingService: "Opening…",
    openServiceError: "Could not open this job. Try again.",
    start: "Jobs from", end: "Jobs through", apply: "Apply dates", chooseDates: "Choose dates",
    invalidPeriod: "Choose a valid start and end date, up to 31 days inclusive.",
    dateRule: "Completed jobs count on the day of the job. The first and the last day are included. Weeks run from Monday to Sunday, Pacific time.",
    client: "Client", allClients: "All clients", unnamedClient: "Client not identified",
    partial: "Partial results. There are more than {limit} jobs in these dates. Choose shorter date ranges to review the rest.",
    emptyPartial: "No eligible jobs in the loaded records. Shorten the date range to review the other records.",
    attention: "{count} jobs need attention in this selection.",
    loading: "Loading these dates…",
    error: "These dates could not be verified. Check your connection and refresh.",
    empty: "No completed jobs in these dates.",
    loadedCount: "Completed jobs loaded",
  },
  pt: {
    attentionOne: "1 serviço precisa de atenção nesta seleção.",
    oneUnknownPayout: "O pagamento de 1 serviço não está confirmado.",
    marginDefinition: "Margem bruta é o que fica com a empresa: o que você cobra dos clientes menos o valor das cleaners nos mesmos serviços, antes das outras despesas e mesmo que o cliente ainda não tenha pago.",
    moneyIssue: "1 serviço com valores incompletos",
    moneyIssues: "{count} serviços com valores incompletos",
    marginPending: "Os totais ficam incompletos até estes valores serem preenchidos.",
    openService: "Abrir serviço",
    openingService: "Abrindo…",
    openServiceError: "Não foi possível abrir este serviço. Tente novamente.",
    start: "Data inicial do serviço", end: "Data final do serviço", apply: "Aplicar datas", chooseDates: "Escolher datas",
    invalidPeriod: "Escolha datas válidas de início e fim, com até 31 dias no total.",
    dateRule: "Contam os serviços concluídos, pela data do serviço. O primeiro e o último dia também contam. As semanas vão de segunda a domingo, no horário do Pacífico.",
    client: "Cliente", allClients: "Todos os clientes", unnamedClient: "Cliente não identificado",
    partial: "Resultados parciais. Há mais de {limit} registros de serviços nessas datas. Escolha períodos menores para revisar os demais serviços.",
    emptyPartial: "Nenhum serviço elegível nos registros carregados. Reduza o período para revisar os demais registros.",
    attention: "{count} serviços precisam de atenção nesta seleção.",
    loading: "Carregando serviços dessas datas…",
    error: "Não foi possível verificar essas datas. Confira a conexão e atualize.",
    empty: "Nenhum serviço concluído nestas datas.",
    loadedCount: "Serviços concluídos carregados",
  },
  es: {
    attentionOne: "1 servicio necesita atención en esta selección.",
    oneUnknownPayout: "El pago de 1 servicio no está confirmado.",
    marginDefinition: "El margen bruto es lo que queda para la empresa: lo que cobras a los clientes menos el pago de las cleaners por los mismos servicios, antes de otros gastos y aunque el cliente todavía no haya pagado.",
    moneyIssue: "1 servicio con importes incompletos",
    moneyIssues: "{count} servicios con importes incompletos",
    marginPending: "Los totales quedan incompletos hasta que se completen estos importes.",
    openService: "Abrir servicio",
    openingService: "Abriendo…",
    openServiceError: "No se pudo abrir este servicio. Inténtalo de nuevo.",
    start: "Fecha inicial del servicio", end: "Fecha final del servicio", apply: "Aplicar fechas", chooseDates: "Elegir fechas",
    invalidPeriod: "Elige fechas válidas de inicio y fin, con un máximo de 31 días en total.",
    dateRule: "Cuentan los servicios completados, por la fecha del servicio. El primer y el último día también cuentan. Las semanas van de lunes a domingo, en horario del Pacífico.",
    client: "Cliente", allClients: "Todos los clientes", unnamedClient: "Cliente sin identificar",
    partial: "Resultados parciales. Hay más de {limit} registros de servicios en estas fechas. Elige períodos más cortos para revisar los demás servicios.",
    emptyPartial: "No hay servicios elegibles en los registros cargados. Acorta el período para revisar los demás registros.",
    attention: "{count} servicios necesitan atención en esta selección.",
    loading: "Cargando los servicios de estas fechas…",
    error: "No se pudieron verificar estas fechas. Comprueba la conexión y actualiza.",
    empty: "No hay servicios completados en estas fechas.",
    loadedCount: "Servicios completados cargados",
  },
};

export function periodMessage(language, key, replacements = {}) {
  const value = (messages[language] || messages.en)[key];
  return value.replace(/\{(\w+)\}/g, (_, replacement) => String(replacements[replacement]));
}

/** Why one service needs a look; hours that wait for approval read the same here and in Payouts. */
export function reasonMessage(reason, translate) {
  return translate(reason === "hours_review" ? "payouts.missingHours" : `weeklyClose.reason.${reason}`);
}
