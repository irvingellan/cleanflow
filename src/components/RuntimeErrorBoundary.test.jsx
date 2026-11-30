import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RuntimeErrorBoundary } from "./RuntimeErrorBoundary.jsx";
import { readRuntimeErrors } from "../features/telemetry/runtimeErrorCapture.js";

function Crash({ shouldThrow = true, message = "Boom at user@example.com" }) {
  if (shouldThrow) {
    throw new Error(message);
  }
  return <div data-testid="healthy-child">OK</div>;
}

describe("RuntimeErrorBoundary", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    delete window.__cleanflowStartup;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    delete window.__cleanflowStartup;
  });

  it("renders children untouched when no error is thrown", () => {
    render(
      <RuntimeErrorBoundary entry="manager">
        <Crash shouldThrow={false} />
      </RuntimeErrorBoundary>,
    );

    expect(screen.getByTestId("healthy-child")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("captures sanitized crash, reveals startup shell, and renders Portuguese copy", () => {
    localStorage.setItem("cleanflow-language", "pt");
    const mounted = vi.fn();
    window.__cleanflowStartup = { mounted };

    render(
      <RuntimeErrorBoundary entry="manager">
        <Crash />
      </RuntimeErrorBoundary>,
    );

    expect(mounted).toHaveBeenCalledTimes(1);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Algo deu errado nesta tela");
    expect(alert).toHaveTextContent("Seus dados salvos continuam seguros");

    const codeText = alert.querySelector("code")?.textContent || "";
    expect(codeText).toMatch(/^CF-[0-9A-F]{8}$/);
    expect(alert).not.toHaveTextContent("user@example.com");

    const stored = readRuntimeErrors(sessionStorage);
    expect(stored).toHaveLength(1);
    expect(stored[0].id).toBe(codeText);
    expect(stored[0].entry).toBe("manager");
    expect(stored[0].message).toBe("Boom at [email]");
  });

  it("renders English and Spanish copy according to stored language", () => {
    localStorage.setItem("cleanflow-language", "es");
    const { unmount } = render(
      <RuntimeErrorBoundary entry="manager">
        <Crash />
      </RuntimeErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Algo salió mal en esta pantalla");
    unmount();

    localStorage.setItem("cleanflow-language", "en");
    render(
      <RuntimeErrorBoundary entry="manager">
        <Crash />
      </RuntimeErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong on this screen");
  });

  it("uses cleanerHub language preference and calls onReload when clicking reload", () => {
    localStorage.setItem("cleanflow.cleanerHub.language", "pt");
    const onReload = vi.fn();

    render(
      <RuntimeErrorBoundary entry="cleanerHub" onReload={onReload}>
        <Crash />
      </RuntimeErrorBoundary>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Recarregar" }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("copies formatted report via clipboard and updates copy button state", async () => {
    localStorage.setItem("cleanflow-language", "pt");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(
      <RuntimeErrorBoundary entry="manager">
        <Crash />
      </RuntimeErrorBoundary>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Copiar código do erro" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Código copiado" })).toBeInTheDocument();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toMatch(/^CleanFlow Error: CF-[0-9A-F]{8}/);
  });

  it("shows selectable diagnostic text fallback when clipboard writeText fails", async () => {
    localStorage.setItem("cleanflow-language", "en");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("NotAllowedError")) },
    });

    render(
      <RuntimeErrorBoundary entry="manager">
        <Crash />
      </RuntimeErrorBoundary>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy error code" }));

    await waitFor(() => {
      expect(screen.getByText(/Copy the text below to share with support/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("alert").querySelector("pre")?.textContent).toMatch(/CleanFlow Error: CF-[0-9A-F]{8}/);
  });
});
