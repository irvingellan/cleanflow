import { Component } from "react";
import {
  formatRuntimeErrorReport,
  recordRuntimeError,
  sanitizeRuntimeError,
} from "../features/telemetry/runtimeErrorCapture.js";
import { getRuntimeErrorMessages } from "./runtimeErrorMessages.js";

/**
 * Top-level React Error Boundary that captures a sanitized diagnostic entry,
 * reveals `#root` if startup had not committed yet, and offers safe reload/copy actions.
 */
export class RuntimeErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      recorded: null,
      copyStatus: "idle",
    };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      error,
      copyStatus: "idle",
    };
  }

  componentDidCatch(error, errorInfo) {
    const recorded = recordRuntimeError({
      source: "react_boundary",
      error,
      entry: this.props.entry || "unknown",
      componentStack: errorInfo?.componentStack,
    });
    this.setState({ recorded });
    try {
      window.__cleanflowStartup?.mounted?.();
    } catch {
      // Ignore startup shell hook errors.
    }
  }

  handleReload = () => {
    if (typeof this.props.onReload === "function") {
      this.props.onReload();
      return;
    }
    window.location.reload();
  };

  handleCopy = async (report) => {
    try {
      if (typeof navigator?.clipboard?.writeText !== "function") {
        this.setState({ copyStatus: "fallback" });
        return;
      }
      await navigator.clipboard.writeText(report);
      this.setState({ copyStatus: "copied" });
    } catch {
      this.setState({ copyStatus: "fallback" });
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const entryName = this.props.entry || "unknown";
    const diagnostic = this.state.recorded
      || sanitizeRuntimeError({
        source: "react_boundary",
        error: this.state.error,
        entry: entryName,
      });
    const report = formatRuntimeErrorReport(diagnostic);
    const messages = getRuntimeErrorMessages(entryName);

    return (
      <main className="cf-runtime-error" role="alert">
        <section className="cf-runtime-error__card">
          <h1 className="cf-runtime-error__title">{messages.title}</h1>
          <p className="cf-runtime-error__body">{messages.body}</p>

          <div className="cf-runtime-error__code-row">
            <span className="cf-runtime-error__code-label">{messages.codeLabel}</span>
            <code className="cf-runtime-error__code">{diagnostic.id}</code>
          </div>

          <div className="cf-runtime-error__actions">
            <button
              type="button"
              className="cf-runtime-error__btn cf-runtime-error__btn--primary"
              onClick={this.handleReload}
            >
              {messages.reload}
            </button>
            <button
              type="button"
              className="cf-runtime-error__btn cf-runtime-error__btn--secondary"
              onClick={() => this.handleCopy(report)}
            >
              {this.state.copyStatus === "copied" ? messages.copied : messages.copyCode}
            </button>
          </div>

          {this.state.copyStatus === "fallback" ? (
            <div className="cf-runtime-error__fallback">
              <p className="cf-runtime-error__hint">{messages.copyHint}</p>
              <pre className="cf-runtime-error__report">{report}</pre>
            </div>
          ) : null}
        </section>
      </main>
    );
  }
}
