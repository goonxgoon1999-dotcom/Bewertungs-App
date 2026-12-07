import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  /* Zwei Seiten: die App (index.html) und die oeffentliche
     Nur-Lese-Ansicht unter /teilen/ (teilen/index.html). */
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        teilen: resolve(__dirname, "teilen/index.html"),
      },
    },
  },
  server: {
    // Beim lokalen Entwickeln: /api an `vercel dev` weiterreichen
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
});
