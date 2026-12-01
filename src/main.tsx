import React from "react";
import ReactDOM from "react-dom/client";
import App from "./panel/App";
import "./panel/styles.css";

async function boot() {
  // Dev-only: allow previewing the panel in a normal browser (see devMock.ts).
  if (import.meta.env.DEV && !(window as any).__TAURI_INTERNALS__) {
    (await import("./panel/devMock")).installDevMock();
  }
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
boot();
