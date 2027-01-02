/**
 * Tests fuer die Layouts (Etappe 3).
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

const GEPRUEFT = [
  "LAYOUTS", "layoutLesen", "layoutMitStart", "einstellungLayoutText", "navigationAktiv",
  "LayoutEinstellung", "UntereLeiste", "KopfNavigation", "KompaktKopf", "APP_NAME",
  "PosterNote", "RasterKachel", "PosterRaster", "SterneAnzeigeContext", "MEDAILLEN",
];
const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-layout-"));
const datei = join(verzeichnis, "app.mjs");
const projekt = new URL("../node_modules/", import.meta.url).href;
await writeFile(
  datei,
  code.replace(/from\s+"(react[^"]*)"/g, (_, n) => 'from "' + projekt + n + '/index.js"') +
    "\nexport { " + GEPRUEFT.join(", ") + " };\n"
);
const app = await import(pathToFileURL(datei).href);
const html = (komp, props) => renderToStaticMarkup(createElement(komp, props));

test("Vier Layouts, Klassisch ist die Vorgabe; Unbekanntes faellt auf Klassisch", () => {
  assert.deepEqual(app.LAYOUTS.map((l) => l.key), ["klassisch", "poster", "regale", "bento"]);
  assert.equal(app.layoutLesen(null), "klassisch");
  assert.equal(app.layoutLesen("quatsch"), "klassisch");
  assert.equal(app.einstellungLayoutText("bento"), "Bento-Start");
});

test("Nur Regale und Bento-Start haben Startseite und Leiste", () => {
  assert.deepEqual(app.LAYOUTS.filter((l) => app.layoutMitStart(l.key)).map((l) => l.key), ["regale", "bento"]);
});

test("Welcher Punkt der Leiste aktiv ist", () => {
  assert.equal(app.navigationAktiv({ showExport: true, activeTab: "stats" }), "mehr");
  assert.equal(app.navigationAktiv({ showExport: false, activeTab: "start" }), "start");
  assert.equal(app.navigationAktiv({ showExport: false, activeTab: "stats" }), "statistik");
  assert.equal(app.navigationAktiv({ showExport: false, activeTab: "series" }), "bibliothek");
  assert.equal(app.navigationAktiv({ showExport: false, activeTab: "minigames" }), null);
});

test("Die Zeile Layout: vier Kacheln, die aktive markiert", () => {
  const h = html(app.LayoutEinstellung, { wahl: "regale", onAendern() {} });
  assert.equal((h.match(/aria-pressed=/g) || []).length, 4);
  assert.match(h, /aria-pressed="true"[^>]*>.*Regale/);
});

test("Die Leiste: vier Punkte, der aktive als aktuelle Seite; bei offener Tastatur weg", () => {
  const h = html(app.UntereLeiste, { aktiv: "statistik", onWaehlen() {} });
  for (const l of ["Start", "Bibliothek", "Statistik", "Mehr"]) assert.ok(h.includes(">" + l + "<"), l);
  assert.equal((h.match(/aria-current="page"/g) || []).length, 1);
  assert.match(h, /aria-current="page"[^>]*>.*?Statistik/);
  assert.match(h, /safe-area-inset-bottom/);
  assert.equal(html(app.UntereLeiste, { aktiv: "start", onWaehlen() {}, versteckt: true }), "");
});

test("Kompakter Kopf: App-Name aus der Konfiguration, Minispiele, kein Statistik- oder Zahnrad-Symbol", () => {
  const h = html(app.KompaktKopf, { xp: 0, geladen: true, onRang() {}, minispieleAktiv: false, onMinispiele() {}, navigation: null });
  assert.ok(h.includes(app.APP_NAME.replace(/'/g, "&#x27;")));
  assert.match(h, /title="Minispiele"/);
  assert.ok(!/title="Statistik"/.test(h));
  assert.ok(!/title="Daten/.test(h));
  assert.match(h, /aria-label="Dein Rang/);
});

test("Im Quelltext: Layout-Zeile direkt unter Design, Leiste nur mit Startseite und unter 960px", () => {
  const design = QUELLE.indexOf('titel="Design"');
  const layout = QUELLE.indexOf('titel="Layout"');
  const teilen = QUELLE.indexOf('titel="Teilen"');
  assert.ok(design > 0 && layout > design && teilen > layout);
  assert.match(QUELLE, /\{mitStart && !istDesktop && \(\s*<UntereLeiste/);
  assert.match(QUELLE, /navigation=\{istDesktop \? <KopfNavigation/);
  assert.match(QUELLE, /useZurueckGeste\(mitStart, zurueckEbenen\)/);
  // Kein Personenname fest im Kopf: der Name kommt aus APP_NAME.
  assert.match(QUELLE, /\{APP_NAME\}\s*<\/div>/);
});

/* ---------------- Poster-Wand ---------------- */

test("Poster-Note: Note mit zwei Stellen, im Sternemodus \"4.5★\"", () => {
  assert.match(html(app.PosterNote, { score: 8.67 }), />8\.67</);
  const sterne = renderToStaticMarkup(
    createElement(app.SterneAnzeigeContext.Provider, { value: true }, createElement(app.PosterNote, { score: 8.67 }))
  );
  assert.match(sterne, />4\.5★</);
  const fuenf = renderToStaticMarkup(
    createElement(app.SterneAnzeigeContext.Provider, { value: true }, createElement(app.PosterNote, { score: 9.53 }))
  );
  assert.match(fuenf, />5★</);
  assert.match(html(app.PosterNote, { score: null }), />–</);
});

test("Raster-Kachel: Platz 1-3 gross in Medaillenfarbe, ab 4 dezent; 2:3 und spaetes Laden", () => {
  const e = { id: "a", title: "Alien", poster: "https://example.org/a.jpg", score: 8.1 };
  const eins = html(app.RasterKachel, { eintrag: e, platz: 1, vorrang: false, onOeffnen() {} });
  assert.ok(eins.includes("color:" + app.MEDAILLEN[1]));
  assert.match(eins, /font-size:38px/);
  assert.match(eins, /aspect-ratio:2 \/ 3/);
  assert.match(eins, /loading="lazy"/);
  const vier = html(app.RasterKachel, { eintrag: e, platz: 4, vorrang: false, onOeffnen() {} });
  assert.ok(!vier.includes(app.MEDAILLEN[1]));
  assert.match(vier, /font-size:11px/);
});

test("Fehlt das Poster, steht der Titel auf neutraler Flaeche", () => {
  const h = html(app.RasterKachel, { eintrag: { id: "b", title: "Cars 2", poster: "", score: 4.5 }, platz: 12, onOeffnen() {} });
  assert.ok(!/<img/.test(h));
  assert.match(h, />Cars 2</);
});

test("Das Raster zeigt die Liste in ihrer Reihenfolge", () => {
  const liste = [
    { id: "1", title: "Erster", poster: "", score: 9 },
    { id: "2", title: "Zweiter", poster: "", score: 9 },
    { id: "3", title: "Dritter", poster: "", score: 8 },
  ];
  const h = html(app.PosterRaster, { liste, onOeffnen() {} });
  const reihenfolge = [...h.matchAll(/aria-label="Platz (\d+): ([^"]+)"/g)].map((m) => m[1] + m[2]);
  assert.deepEqual(reihenfolge, ["1Erster", "2Zweiter", "3Dritter"]);
});

test("Im Quelltext: Poster-Wand ersetzt nur die Liste unter Bewertet", () => {
  assert.match(QUELLE, /const liste = layout === "poster" \? \(/);
  assert.match(QUELLE, /<PosterRaster\s+liste=\{filtered\}/);
  assert.match(QUELLE, /\.poster-raster \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); \}/);
});
