import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, beforeEach, vi } from "vitest";
import { saveCleanerLanguage } from "./cleanerLanguage.js";
import { TranslationProvider, messages, translateInLanguage, usePublicTranslation, useTranslation } from "./translations.js";

function PublicLanguageProbe({ preferredLanguage }) {
  const { language, setLanguage, translate } = usePublicTranslation(preferredLanguage);
  return (
    <div>
      <span>{language}</span>
      <span>{translate("publicOffer.title")}</span>
      <button type="button" onClick={() => setLanguage("es")}>Choose Spanish</button>
    </div>
  );
}

describe("public cleaner language", () => {
  beforeEach(() => window.localStorage.clear());

  it("uses the Cleaner preference locally and allows an override without changing manager UI preference", async () => {
    window.localStorage.setItem("cleanflow-language", "en");
    render(
      <TranslationProvider>
        <PublicLanguageProbe preferredLanguage="pt" />
      </TranslationProvider>,
    );

    await waitFor(() => expect(screen.getByText("pt")).toBeVisible());
    expect(screen.getByText("Você pode fazer esta limpeza?")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Choose Spanish" }));
    expect(screen.getByText("es")).toBeVisible();
    expect(screen.getByText("¿Puedes hacer esta limpieza?")).toBeVisible();
    expect(window.localStorage.getItem("cleanflow-language")).toBe("en");
  });

  it.each([[undefined], ["fr"], ["pt-BR"]])("uses English rather than a manager/browser locale for invalid preference %s", async (preferredLanguage) => {
    window.localStorage.setItem("cleanflow-language", "es");
    render(
      <TranslationProvider>
        <PublicLanguageProbe preferredLanguage={preferredLanguage} />
      </TranslationProvider>,
    );

    expect(await screen.findByText("en")).toBeVisible();
    expect(screen.getByText("Can you do this cleaning?")).toBeVisible();
    expect(window.localStorage.getItem("cleanflow-language")).toBe("es");
  });

  it("keeps the language the cleaner chose on this phone when the link opens again", () => {
    const first = render(<PublicLanguageProbe preferredLanguage="pt" />);
    fireEvent.click(screen.getByRole("button", { name: "Choose Spanish" }));
    first.unmount();

    render(<PublicLanguageProbe preferredLanguage="pt" />);
    expect(screen.getByText("es")).toBeVisible();
  });

  it("opens a link in the language the cleaner uses in her own app", () => {
    saveCleanerLanguage("es");
    render(<PublicLanguageProbe preferredLanguage="pt" />);
    expect(screen.getByText("es")).toBeVisible();
  });

  it("ignores a saved language the app does not speak", () => {
    saveCleanerLanguage("fr");
    render(<PublicLanguageProbe preferredLanguage="pt" />);
    expect(screen.getByText("pt")).toBeVisible();
  });
});

function AppLanguageProbe() {
  const { language, setLanguage } = useTranslation();
  return <button type="button" onClick={() => setLanguage("es")}>{language}</button>;
}

describe("first visit", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it.each([
    [["pt-BR", "en-US"], "pt"], [["es-CO"], "es"], [["fr-FR", "es-US", "en"], "es"], [["en-US"], "en"], [["de"], "en"], [[], "en"],
  ])("a phone in %j opens in %s", (languages, expected) => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
    render(<TranslationProvider><AppLanguageProbe /></TranslationProvider>);
    expect(screen.getByRole("button")).toHaveTextContent(expected);
  });

  it("the language chosen before wins over the phone, and the page says which language it is in", () => {
    window.localStorage.setItem("cleanflow-language", "en");
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["pt-BR"]);
    render(<TranslationProvider><AppLanguageProbe /></TranslationProvider>);
    expect(screen.getByRole("button")).toHaveTextContent("en");
    expect(document.documentElement).toHaveAttribute("lang", "en");
    fireEvent.click(screen.getByRole("button"));
    expect(document.documentElement).toHaveAttribute("lang", "es");
  });
});

describe("counts", () => {
  it("uses the sentence for one when there is one", () => {
    expect(translateInLanguage("pt", "jobs.photoCount", { count: 1 })).toBe("1 foto");
    expect(translateInLanguage("pt", "jobs.photoCount", { count: 2 })).toBe("2 fotos");
    expect(translateInLanguage("en", "jobs.results", { count: 1 })).toBe("1 job");
    expect(translateInLanguage("es", "interest.title", { count: 1 })).toBe("1 cleaner con interés");
    expect(translateInLanguage("pt", "photoViewer.counter", { index: 1, count: 1 })).toBe("Foto 1 de 1");
  });

  it("never leaves the plural in brackets", () => {
    const bracketed = Object.values(messages).flatMap((texts) => (
      Object.entries(texts).filter(([, text]) => /\p{L}\((s|es|as|os|is|ns|ões)\)/iu.test(text)).map(([key]) => key)
    ));
    expect(bracketed).toEqual([]);
  });
});
