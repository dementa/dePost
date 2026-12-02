import { Component, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

// Send crashes to the Mac (.cache/client-errors.log) so phone-only problems can be diagnosed.
const report = (kind: string, detail: unknown) => {
  const text =
    detail instanceof Error ? `${detail.name}: ${detail.message}\n${detail.stack ?? ""}` : String(detail);
  const body = `${kind} @ ${location.href}\n${text}`;
  try {
    if (!navigator.sendBeacon?.("/api/client-error", body)) {
      fetch("/api/client-error", { method: "POST", body, keepalive: true }).catch(() => {});
    }
  } catch {
    // reporting must never throw
  }
};
window.addEventListener("error", (e) => report("window.error", e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => report("unhandledrejection", e.reason));

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    report("react", `${error.name}: ${error.message}\n${info.componentStack ?? ""}`);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <h2>Something went wrong</h2>
        <p className="muted">The error was sent to your Mac so it can be fixed. Your songs are safe.</p>
        <code>{this.state.error.message}</code>
        <button className="btn btn-primary" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
