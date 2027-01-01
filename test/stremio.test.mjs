/**
 * Tests fuer Abschnitt E: "In Stremio oeffnen".
 *
 *   npm test
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { transform } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const GEPRUEFT = ["stremioZiel", "StremioKnopf", "AmSchauenZeile"];
const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-stremio-"));
const datei = join(verzeichnis, "app.mjs");
const projekt = new URL("../node_modules/", import.meta.url).href;
await writeFile(
  datei,
  code.replace(/from\s+"(react[^"]*)"/g, (_, n) => 'from "' + projekt + n + '/index.js"') +
    "\nexport { " + GEPRUEFT.join(", ") + " };\n"
);
const app = await import(pathToFileURL(datei).href);

const SERIE = { title: "The Office", imdbId: "tt0386676", episodesPerSeason: [6, 22, 25], staffelNr: 3, folgeNr: 7 };

test("Film: Detailseite mit doppelter Kennung", () => {
  assert.deepEqual(app.stremioZiel({ title: "Inception", imdbId: "tt1375666" }, "movie"), {
    href: "stremio:///detail/movie/tt1375666/tt1375666", label: "In Stremio öffnen",
  });
});

test("Am Schauen: die naechste Folge nach der zuletzt gesehenen", () => {
  assert.deepEqual(app.stremioZiel(SERIE, "series", true), {
    href: "stremio:///detail/series/tt0386676/tt0386676:3:8", label: "Stremio · S3 F8",
  });
  // folgeNr 0 = noch nichts gesehen -> Folge 1
  assert.equal(app.stremioZiel({ ...SERIE, folgeNr: 0 }, "kids", true).label, "Stremio · S3 F1");
});

test("Staffelende: Folge 1 der naechsten Staffel; Serie durch: Serienseite", () => {
  assert.equal(app.stremioZiel({ ...SERIE, staffelNr: 2, folgeNr: 22 }, "adultanim", true).label, "Stremio · S3 F1");
  assert.deepEqual(app.stremioZiel({ ...SERIE, folgeNr: 25 }, "series", true), {
    href: "stremio:///detail/series/tt0386676", label: "In Stremio öffnen",
  });
});

test("Detailansicht und Anime: immer die Serienseite", () => {
  assert.equal(app.stremioZiel(SERIE, "series").href, "stremio:///detail/series/tt0386676");
  assert.equal(app.stremioZiel(SERIE, "anime", true).href, "stremio:///detail/series/tt0386676");
});

test("Comedy/Dokus nach Art; Doku-Serie ohne Folge; Spiele ohne Knopf", () => {
  assert.equal(app.stremioZiel({ ...SERIE, medienart: "tv" }, "comedy", true).label, "Stremio · S3 F8");
  assert.equal(app.stremioZiel({ title: "Rush Hour", imdbId: "tt0120812", medienart: "movie" }, "comedy", true).href,
    "stremio:///detail/movie/tt0120812/tt0120812");
  assert.equal(app.stremioZiel({ ...SERIE, medienart: "tv" }, "doku", true).href, "stremio:///detail/series/tt0386676");
  assert.equal(app.stremioZiel({ title: "Portal", imdbId: "tt1" }, "game"), null);
});

test("Ohne IMDb-Kennung: Suche nach dem Titel", () => {
  assert.deepEqual(app.stremioZiel({ title: "Kleine Prinzessin & Co" }, "kids", true), {
    href: "stremio:///search?search=Kleine%20Prinzessin%20%26%20Co", label: "In Stremio öffnen",
  });
});

test("Knopf ist ein normaler Verweis; in Am Schauen mit Folge", () => {
  const html = renderToStaticMarkup(createElement(app.AmSchauenZeile, {
    eintrag: { id: "x", ...SERIE, watchlist: false }, category: "series", akzent: "#fff",
    onWeiter() {}, onStand() {}, onAus() {}, ausLabel: "Am Schauen",
  }));
  assert.ok(html.includes('href="stremio:///detail/series/tt0386676/tt0386676:3:8"'));
  assert.ok(html.includes("Stremio · S3 F8"));
  assert.equal(renderToStaticMarkup(createElement(app.StremioKnopf, { entry: { title: "P" }, category: "game" })), "");
});
