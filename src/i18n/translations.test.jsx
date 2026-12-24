import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, beforeEach } from "vitest";
import { TranslationProvider, messages, translateInLanguage, usePublicTranslation } from "./translations.js";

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
    expect(screen.getByText("Oportunidade de limpeza")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Choose Spanish" }));
    expect(screen.getByText("es")).toBeVisible();
    expect(screen.getByText("Oportunidad de limpieza")).toBeVisible();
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
    expect(screen.getByText("Cleaning opportunity")).toBeVisible();
    expect(window.localStorage.getItem("cleanflow-language")).toBe("es");
  });
});

describe("counts", () => {
  it("uses the sentence for one when there is one", () => {
    expect(translateInLanguage("pt", "jobs.photoCount", { count: 1 })).toBe("1 foto");
    expect(translateInLanguage("pt", "jobs.photoCount", { count: 2 })).toBe("2 fotos");
    expect(translateInLanguage("en", "jobs.results", { count: 1 })).toBe("1 service");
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
