import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/tokens.css";
import "./styles/app.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App bookmarkletLink={__BOOKMARKLET_LINK__} workerUrl={__WORKER_URL__} googleClientId={__GOOGLE_CLIENT_ID__} />
  </StrictMode>,
);
