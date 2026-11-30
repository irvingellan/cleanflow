export const runtimeErrorMessages = {
  pt: {
    title: "Algo deu errado nesta tela",
    body: "Seus dados salvos continuam seguros. Recarregue a página para continuar.",
    reload: "Recarregar",
    copyCode: "Copiar código do erro",
    copied: "Código copiado",
    codeLabel: "Código de diagnóstico",
    copyHint: "Copie o texto abaixo para enviar ao suporte:",
  },
  en: {
    title: "Something went wrong on this screen",
    body: "Your saved data is safe. Reload the page to continue.",
    reload: "Reload",
    copyCode: "Copy error code",
    copied: "Code copied",
    codeLabel: "Diagnostic code",
    copyHint: "Copy the text below to share with support:",
  },
  es: {
    title: "Algo salió mal en esta pantalla",
    body: "Tus datos guardados siguen seguros. Recarga la página para continuar.",
    reload: "Recargar",
    copyCode: "Copiar código del error",
    copied: "Código copiado",
    codeLabel: "Código de diagnóstico",
    copyHint: "Copia el texto de abajo para enviarlo a soporte:",
  },
};

function normalizeSupportedLanguage(value) {
  if (typeof value !== "string") return "";
  const prefix = value.trim().toLowerCase().slice(0, 2);
  return prefix === "pt" || prefix === "en" || prefix === "es" ? prefix : "";
}

export function detectRuntimeErrorLanguage(entry = "unknown", env = globalThis) {
  try {
    const storage = env?.localStorage;
    if (storage) {
      if (entry === "cleanerHub") {
        const cleanerLang = normalizeSupportedLanguage(storage.getItem("cleanflow.cleanerHub.language"));
        if (cleanerLang) return cleanerLang;
      }
      const appLang = normalizeSupportedLanguage(storage.getItem("cleanflow-language"));
      if (appLang) return appLang;
    }
  } catch {
    // Ignore storage access errors in restricted/private browser modes.
  }

  const navLang = normalizeSupportedLanguage(env?.navigator?.language);
  if (navLang) return navLang;

  return entry === "cleanerHub" ? "pt" : "en";
}

export function getRuntimeErrorMessages(entry = "unknown", env = globalThis) {
  const language = detectRuntimeErrorLanguage(entry, env);
  return runtimeErrorMessages[language] || runtimeErrorMessages.en;
}
