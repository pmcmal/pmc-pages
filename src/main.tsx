import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./globals.css";
// Po globals.css: motywy nadpisuja tokeny Luny przez kolejnosc w kaskadzie.
import "./themes.css";
import "./i18n";

createRoot(document.getElementById("root")!).render(<App />);