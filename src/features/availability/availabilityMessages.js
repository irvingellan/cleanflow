const messages = {
  managerTitle: ["Dias indisponíveis", "Unavailable days", "Días no disponibles"],
  title: ["Dias em que não posso trabalhar", "Days I cannot work", "Días en los que no puedo trabajar"],
  add: ["Adicionar período", "Add a period", "Agregar período"],
  save: ["Salvar período", "Save period", "Guardar período"],
  cancel: ["Cancelar", "Cancel", "Cancelar"],
  remove: ["Remover", "Remove", "Quitar"],
  from: ["De", "From", "Desde"],
  to: ["Até", "To", "Hasta"],
  partial: ["Parte do dia", "Part of the day", "Parte del día"],
  startTime: ["Hora inicial", "Start time", "Hora inicial"],
  endTime: ["Hora final", "End time", "Hora final"],
  allDay: ["Dia inteiro", "All day", "Todo el día"],
  allDays: ["Dias inteiros", "Full days", "Días completos"],
  empty: ["Nenhum período adicionado.", "No periods added.", "No hay períodos agregados."],
  loading: ["Carregando períodos…", "Loading periods…", "Cargando períodos…"],
  loadError: ["Não foi possível carregar os períodos.", "Could not load the periods.", "No se pudieron cargar los períodos."],
  retry: ["Tentar de novo", "Try again", "Volver a intentar"],
  actionError: ["Não foi possível salvar a alteração. Tente de novo.", "Could not save the change. Try again.", "No se pudo guardar el cambio. Vuelve a intentarlo."],
  capacity: ["O limite é de 30 períodos. Remova um para adicionar outro.", "You can have up to 30 periods. Remove one to add another.", "El límite es de 30 períodos. Quita uno para agregar otro."],
  dates: ["Confira as datas inicial e final.", "Check the start and end dates.", "Revisa las fechas inicial y final."],
  past: ["O período precisa incluir hoje ou uma data futura.", "The period must include today or a future date.", "El período debe incluir hoy o una fecha futura."],
  duration: ["Escolha um período de até 366 dias.", "Choose a period of up to 366 days.", "Elige un período de hasta 366 días."],
  times: ["Informe as duas horas. A hora final deve ser posterior à inicial.", "Enter both times. The end must be after the start.", "Indica ambas horas. La hora final debe ser posterior a la inicial."],
  added: ["Período adicionado.", "Period added.", "Período agregado."],
  removed: ["Período removido.", "Period removed.", "Período eliminado."],
  conflictOne: ["Você já tem 1 serviço nestas datas. Para folgar, fale com a gerente.", "You already have 1 job on these dates. To take time off, talk to the manager.", "Ya tienes 1 servicio en estas fechas. Para pedir tiempo libre, habla con la gerente."],
  conflictMany: ["Você já tem {count} serviços nestas datas. Para folgar, fale com a gerente.", "You already have {count} jobs on these dates. To take time off, talk to the manager.", "Ya tienes {count} servicios en estas fechas. Para pedir tiempo libre, habla con la gerente."],
  assignedService: ["Já existe um serviço seu nestas datas. Para folgar, fale com a gerente.", "You already have a job on these dates. To take time off, talk to the manager.", "Ya tienes un servicio en estas fechas. Para pedir tiempo libre, habla con la gerente."],
  managerConflictOne: ["Esta cleaner já tem 1 serviço nestas datas. Abra o serviço para tirar a cleaner e oferecer a outra.", "This cleaner already has 1 job on these dates. Open the job to remove them and offer it to another cleaner.", "Esta cleaner ya tiene 1 servicio en estas fechas. Abre el servicio para quitar a la cleaner y ofrecerlo a otra."],
  managerConflictMany: ["Esta cleaner já tem {count} serviços nestas datas. Abra cada serviço para tirar a cleaner e oferecer a outra.", "This cleaner already has {count} jobs on these dates. Open each job to remove them and offer it to another cleaner.", "Esta cleaner ya tiene {count} servicios en estas fechas. Abre cada servicio para quitar a la cleaner y ofrecerlo a otra."],
};

export function availabilityMessage(language, key, values = {}) {
  const message = messages[key][{ pt: 0, en: 1, es: 2 }[language] ?? 1];
  return message.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));
}
