/* Einstieg der oeffentlichen Nur-Lese-Ansicht (/teilen/). Rendert
   ausschliesslich TeilenSeite — die App selbst wird hier nicht
   gestartet. */
import React from "react";
import { createRoot } from "react-dom/client";
import { TeilenSeite } from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <TeilenSeite />
  </React.StrictMode>
);
