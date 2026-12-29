import { Component, type ErrorInfo, type ReactNode } from "react";
import i18n from "@/i18n";

interface Props {
  children: ReactNode;
}
interface State {
  failed: boolean;
}

// Klasa, bo React nie ma hooka na bledy renderowania. Bez granicy jeden wyjatek
// w renderze (albo nieudany import lazy-chunka po deployu) zostawial bialy ekran
// na calej stronie. Reset przy zmianie trasy robimy kluczem (key=pathname)
// w App.tsx, wiec tu nie trzeba nic nasluchiwac.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ErrorBoundary:", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    // Zwykle <a> zamiast <Link>: po bledzie chcemy pelnego przeladowania,
    // zeby pobrac swiezy index i chunki.
    return (
      <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-2xl font-bold">{i18n.t("error.title")}</h1>
        <p className="max-w-md text-muted-foreground">{i18n.t("error.body")}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md bg-primary px-4 py-2 text-primary-foreground font-medium"
          >
            {i18n.t("error.reload")}
          </button>
          <a href="/" className="rounded-md border border-border px-4 py-2 font-medium">
            {i18n.t("error.home")}
          </a>
        </div>
      </div>
    );
  }
}
