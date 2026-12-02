import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installCopyKeys, installText } from "./installCopy.js";
import { InstallGuide } from "./InstallGuide.jsx";
import { InstallInviteCard, InstallSheet, useInstallInvite } from "./InstallInvite.jsx";
import { resetInstallPromptForTests } from "./installPrompt.js";

const base = { language: "pt", audience: "cleaner", iconSrc: "/agenda-icon-192.png", appName: "Minha agenda" };
const ios = { device: "ios", inApp: false, phoneBrowser: "default", computerBrowser: "safari" };

afterEach(() => { vi.restoreAllMocks(); resetInstallPromptForTests(); });

describe("install copy", () => {
  it("has every text in Portuguese, English and Spanish", () => {
    for (const key of installCopyKeys) {
      for (const language of ["pt", "en", "es"]) expect(installText(language, key), `${key}/${language}`).not.toBe(key);
    }
    expect(installText("pt", "step", { n: 2, total: 4 })).toBe("Passo 2 de 4");
  });
});

describe("InstallGuide", () => {
  it("walks the iPhone steps one at a time, with buttons, dots, keys and swipe", async () => {
    const onDone = vi.fn();
    render(<InstallGuide {...base} initialTarget={ios} onDone={onDone} />);
    expect(screen.getByRole("heading", { name: "Coloque sua agenda na tela inicial" })).toBeInTheDocument();
    expect(screen.getByText("Passo 1 de 4")).toBeInTheDocument();
    expect(screen.getByText("Toque em ⋯ na barra do Safari e depois em Compartilhar.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Instalar agora" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Próximo" }));
    expect(screen.getByText("Role a lista e toque em “Adicionar à Tela de Início”.")).toBeInTheDocument();
    expect(document.querySelector('[data-scene="ios-share"]')).not.toBeNull();

    const stage = screen.getByRole("group", { name: "Passo 2 de 4" });
    fireEvent.keyDown(stage, { key: "ArrowRight" });
    expect(screen.getByText("Deixe “Abrir como App Web” ligado e toque em Adicionar.")).toBeInTheDocument();
    fireEvent.touchStart(stage, { touches: [{ clientX: 200 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 100 }] });
    expect(screen.getByText("Passo 4 de 4")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ir para o passo 1" }));
    expect(screen.getByText("Passo 1 de 4")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ir para o passo 4" }));

    await userEvent.click(screen.getByRole("button", { name: "Já adicionei" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Pronto!" })).toHaveFocus();
    expect(screen.getByText(/Procure o ícone “Minha agenda” na tela inicial/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ver de novo" }));
    expect(screen.getByText("Passo 1 de 4")).toBeInTheDocument();
  });

  it("switches device and computer browser on request", async () => {
    render(<InstallGuide {...base} audience="manager" language="en" initialTarget={ios} />);
    await userEvent.click(screen.getByRole("button", { name: "Computer" }));
    expect(screen.getByRole("button", { name: "Computer" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Safari (Mac)" }));
    expect(screen.getByText("In Safari, open the File menu at the top of the screen.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Click “Add to Dock…”.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edge" }));
    expect(screen.getByText("Step 1 of 3")).toBeInTheDocument();
    expect(screen.getByText("Not there? Menu … › Apps › Install this site as an app.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Android" }));
    expect(screen.getByText("Tap the three dots ⋮ at the top corner.")).toBeInTheDocument();
  });

  it("installs in one tap where the browser allows it", async () => {
    const prompt = vi.fn(async () => "accepted");
    const onDone = vi.fn();
    render(<InstallGuide {...base} initialTarget={{ ...ios, device: "android" }} install={{ canPrompt: true, prompt }} onDone={onDone} />);
    await userEvent.click(screen.getByRole("button", { name: "Instalar agora" }));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Pronto!" })).toBeInTheDocument();
  });

  it("falls back to the steps when the browser refuses", async () => {
    const prompt = vi.fn(async () => "unavailable");
    render(<InstallGuide {...base} initialTarget={{ ...ios, device: "android" }} install={{ canPrompt: true, prompt }} />);
    await userEvent.click(screen.getByRole("button", { name: "Instalar agora" }));
    expect(screen.getByText("O navegador não abriu a instalação. Siga os passos abaixo.")).toBeInTheDocument();
    expect(screen.getByText("Passo 1 de 4")).toBeInTheDocument();
  });

  it("asks to open the browser first inside another app, and copies the link", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<InstallGuide {...base} initialTarget={{ ...ios, inApp: true }} install={{ canPrompt: true, prompt: vi.fn() }} />);
    expect(screen.getByText("Abra no navegador primeiro")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Instalar agora" })).not.toBeInTheDocument();
    expect(screen.getByText("Passo 1 de 6")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Copiar link" }));
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(screen.getByRole("status")).toHaveTextContent("Link copiado");
  });

  it("tells the person when they are already in the installed app", () => {
    render(<InstallGuide {...base} standalone onClose={() => {}} />);
    expect(screen.getByText("Você já está no app instalado.")).toBeInTheDocument();
    expect(screen.queryByText(/Passo 1/)).not.toBeInTheDocument();
  });

  it("warns that Firefox on a computer cannot install", () => {
    render(<InstallGuide {...base} initialTarget={{ device: "computer", computerBrowser: "chrome", unsupported: true }} />);
    expect(screen.getByText(/O Firefox do computador não instala apps/)).toBeInTheDocument();
  });
});

function InviteHarness({ audience = "manager" }) {
  const invite = useInstallInvite(audience);
  return <InstallInviteCard language="pt" audience={audience} invite={invite} iconSrc="/icon-192.png" onOpenGuide={() => {}} />;
}

describe("InstallInviteCard", () => {
  beforeEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });

  it("waits for the second visit and remembers Not now", async () => {
    const first = render(<InviteHarness />);
    expect(screen.queryByTestId("install-invite")).not.toBeInTheDocument();
    first.unmount();
    window.sessionStorage.clear();
    const second = render(<InviteHarness />);
    expect(await screen.findByTestId("install-invite")).toHaveTextContent("Instale o CleanFlow");
    expect(screen.queryByRole("button", { name: "Instalar" })).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Agora não" })[0]);
    expect(screen.queryByTestId("install-invite")).not.toBeInTheDocument();
    second.unmount();
    window.sessionStorage.clear();
    render(<InviteHarness />);
    expect(screen.queryByTestId("install-invite")).not.toBeInTheDocument();
  });

  it("offers one-tap install when the browser has captured an offer", async () => {
    window.localStorage.setItem("cleanflow.installInvite.manager", JSON.stringify({ visits: 1 }));
    render(<InviteHarness />);
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = vi.fn(async () => {});
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    act(() => { window.dispatchEvent(event); });
    await userEvent.click(await screen.findByRole("button", { name: "Instalar" }));
    expect(event.prompt).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId("install-invite")).not.toBeInTheDocument());
    expect(JSON.parse(window.localStorage.getItem("cleanflow.installInvite.manager")).doneAt).toBeGreaterThan(0);
  });
});

describe("InstallSheet", () => {
  it("opens over the screen, closes on Escape and returns focus", async () => {
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return <><button type="button" onClick={() => setOpen(true)}>abrir</button>
        <InstallSheet open={open} onClose={() => setOpen(false)} {...base} audience="client" initialTarget={ios} /></>;
    }
    const React = await import("react");
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "abrir" });
    await userEvent.click(opener);
    expect(screen.getByRole("dialog", { name: "Guarde seu portal na tela inicial" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Guarde seu portal na tela inicial" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
