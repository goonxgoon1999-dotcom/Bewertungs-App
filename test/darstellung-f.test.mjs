/**
 * Tests fuer Abschnitt F: Darstellung.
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

process.env.TMDB_API_KEY = "test-key";

const GEPRUEFT = ["lateinischeRegie", "regieNichtLateinisch", "WatchlistZeile", "AngabenZeile", "BottomSheet"];
const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-f-"));
const datei = join(verzeichnis, "app.mjs");
const projekt = new URL("../node_modules/", import.meta.url).href;
await writeFile(
  datei,
  code.replace(/from\s+"(react[^"]*)"/g, (_, n) => 'from "' + projekt + n + '/index.js"') +
    "\nexport { " + GEPRUEFT.join(", ") + " };\n"
);
const app = await import(pathToFileURL(datei).href);
const { personenName, istLateinisch } = await import("../api/poster.js");

test("Server: lateinische Schreibweise bevorzugt, Originalschrift geht als nativ mit", () => {
  assert.deepEqual(personenName({ name: "宮崎 駿", original_name: "Hayao Miyazaki" }), { name: "Hayao Miyazaki", nativ: "宮崎 駿" });
  assert.deepEqual(personenName({ name: "Hayao Miyazaki", original_name: "宮崎 駿" }), { name: "Hayao Miyazaki", nativ: "宮崎 駿" });
  assert.deepEqual(personenName({ name: "Christopher Nolan", original_name: "Christopher Nolan" }), { name: "Christopher Nolan", nativ: null });
  // Keine lateinische Schreibweise vorhanden: bleibt, wie es ist.
  assert.deepEqual(personenName({ name: "是枝裕和", original_name: "是枝裕和" }), { name: "是枝裕和", nativ: null });
  assert.equal(istLateinisch("Alfonso Cuarón"), true);
  assert.equal(istLateinisch("봉준호"), false);
});

test("Server: TMDB-Details liefern die lateinische Regie", async () => {
  const { default: poster } = await import("../api/poster.js");
  const echt = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    const j = u.includes("/search/movie")
      ? { results: [{ id: 129, title: "Chihiros Reise ins Zauberland", original_title: "千と千尋の神隠し", release_date: "2001-07-20", poster_path: "/p.jpg" }] }
      : u.includes("/movie/129")
        ? { release_date: "2001-07-20", credits: { crew: [{ job: "Director", name: "宮崎 駿", original_name: "Hayao Miyazaki" }] } }
        : { results: [] };
    return { ok: true, status: 200, statusText: "OK", json: async () => j };
  };
  try {
    const res = { headers: {}, setHeader() {}, status() { return res; }, json(b) { res.body = b; return res; } };
    await poster({ query: { title: "Chihiros Reise ins Zauberland", category: "movie", nurKennung: "1" } }, res);
    assert.equal(res.body.director, "Hayao Miyazaki");
    assert.equal(res.body.directorNativ, "宮崎 駿");
  } finally {
    globalThis.fetch = echt;
  }
});

test("Client: gespeicherter Name wird nur ersetzt, wenn er genau die Originalschrift der Quelle ist", () => {
  const gefunden = { director: "Hayao Miyazaki", directorNativ: "宮崎 駿" };
  assert.equal(app.lateinischeRegie({ director: "宮崎駿" }, gefunden), "Hayao Miyazaki");
  // Von Hand anders eingetragen (auch in Originalschrift): bleibt.
  assert.equal(app.lateinischeRegie({ director: "宮崎 吾朗" }, gefunden), null);
  // Lateinisch gespeichert (auch von Hand): wird gar nicht erst angefasst.
  assert.equal(app.lateinischeRegie({ director: "Miyazaki Hayao" }, gefunden), null);
  assert.equal(app.regieNichtLateinisch("Miyazaki Hayao"), false);
  // Quelle ohne lateinische Schreibweise: nichts.
  assert.equal(app.lateinischeRegie({ director: "宮崎駿" }, { director: "宮崎駿", directorNativ: null }), null);
});

test("Nachlade-Schleife: Regie fuellen nur, wenn leer; ersetzen nur ueber lateinischeRegie", () => {
  assert.match(QUELLE, /if \(!job\.entry\.director && typeof gefunden\.director === "string"/);
  assert.match(QUELLE, /const latein = lateinischeRegie\(job\.entry, gefunden\);\s+if \(latein\) aenderung\.director = latein;/);
});

test("Watchlist-Zeile: drei Knoepfe ohne Umbruch in einer Reihe, nie gekuerzt", () => {
  const html = renderToStaticMarkup(createElement(app.WatchlistZeile, {
    eintrag: { id: "w", title: "Dune: Part Two", watchlist: true, values: {}, personal: null, seasons: [] },
    merkliste: "Watchlist", amSchauenLabelText: "Am Schauen", onAbbrechen() {}, onBewerten() {}, onAmSchauen() {}, onEntfernen() {},
  }));
  assert.ok(!html.includes(">Abbrechen<"));
  assert.match(html, /flex-wrap:nowrap/);
  // A2: kein Knopftext endet mit "…" — nichts wird gekuerzt.
  const reihe = html.slice(html.indexOf('class="zeilen-knopfreihe"'));
  assert.ok(!/text-overflow:ellipsis/.test(reihe));
  assert.match(reihe, />✓ Ansehen<\/button>/);
  assert.match(reihe, /Anfangen<\/button>/);
  assert.match(reihe, /aria-label="Dune: Part Two: weitere Aktionen"/);
});

test("Podest: Jahr/Regie heller ueber die Farbe, die Flaeche bleibt", () => {
  const html = renderToStaticMarkup(createElement(app.AngabenZeile, {
    eintrag: { category: "movie", releaseYear: 2001, director: "Hayao Miyazaki" }, farbe: "#B9B5AC",
  }));
  assert.match(html, /color:#B9B5AC/);
  // In den Themen-Designs traegt die Design-Datei die Farbe (rang.themen).
  assert.match(QUELLE, /farbe=\{rang\.klasse && !rang\.themen \? PODEST_ANGABEN_FARBE : undefined\}/);
});

test("Filter-Blatt: fester Kopf und Fuss, nur die Mitte rollt", () => {
  const html = renderToStaticMarkup(createElement(app.BottomSheet, {
    title: "Filter", onClose() {}, fuss: createElement("button", null, "Anwenden"), children: createElement("p", null, "Mitte"),
  }));
  assert.match(html, /max-height:85vh;overflow-y:hidden;.*display:flex;flex-direction:column/);
  assert.match(html, /overflow-y:auto[^>]*><p>Mitte<\/p><\/div><div style="flex-shrink:0[^>]*><button>Anwenden/);
});
