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
