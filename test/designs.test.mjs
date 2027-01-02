/**
 * Tests fuer die Designs (Etappe 2).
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

const GEPRUEFT = ["DESIGNS", "designLesen", "designAnwenden", "einstellungDesignText", "DesignEinstellung", "accentFor"];
const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const INDEX = await readFile(new URL("../index.html", import.meta.url), "utf8");
const TEILEN = await readFile(new URL("../teilen/index.html", import.meta.url), "utf8");
const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-design-"));
const datei = join(verzeichnis, "app.mjs");
const projekt = new URL("../node_modules/", import.meta.url).href;
await writeFile(
  datei,
  code.replace(/from\s+"(react[^"]*)"/g, (_, n) => 'from "' + projekt + n + '/index.js"') +
    "\nexport { " + GEPRUEFT.join(", ") + " };\n"
);
const app = await import(pathToFileURL(datei).href);

test("Vier Designs, Klassisch ist die Vorgabe; Unbekanntes faellt auf Klassisch", () => {
  assert.deepEqual(app.DESIGNS.map((d) => d.key), ["klassisch", "editorial", "neon", "aurora"]);
  assert.equal(app.designLesen(null), "klassisch");
  assert.equal(app.designLesen("quatsch"), "klassisch");
  assert.equal(app.designLesen("neon"), "neon");
  assert.equal(app.einstellungDesignText("aurora"), "Aurora Glass");
});

test("Klassisch setzt keine einzige Variable — nur die drei neuen Designs tun das", () => {
  const selektoren = [...INDEX.matchAll(/^\s*(html\[data-design="([a-z]+)"\])\s*\{/gm)].map((m) => m[2]);
  assert.deepEqual(selektoren, ["editorial", "neon", "aurora"]);
  assert.ok(!/:root\s*\{/.test(INDEX), "keine globalen Variablen");
  assert.ok(!/data-design="klassisch"/.test(INDEX));
});

test("index.html und DESIGNS passen zusammen (Statusleiste, Schriften)", () => {
  for (const d of app.DESIGNS.filter((x) => x.key !== "klassisch")) {
    assert.ok(INDEX.includes(d.key + ': ["' + d.themeColor + '", "' + d.schriften + '"]'), d.key);
  }
  assert.match(INDEX, /<meta name="theme-color" content="#17171A" \/>/);
  // Das Skript steht im <head>, vor der App.
  assert.ok(INDEX.indexOf('localStorage.getItem("bewertungsapp.design")') < INDEX.indexOf('src="/src/main.jsx"'));
});

test("/teilen bleibt immer Klassisch", () => {
  assert.ok(!/data-design/.test(TEILEN));
  assert.ok(!/bewertungsapp\.design/.test(TEILEN));
});

function falschesDokument() {
  const attr = {}; const kopf = []; const meta = { inhalt: "#17171A", setAttribute(_, w) { this.inhalt = w; } };
  return {
    documentElement: { setAttribute: (k, w) => { attr[k] = w; }, removeAttribute: (k) => { delete attr[k]; } },
    head: { appendChild: (l) => kopf.push(l) },
    querySelector: (sel) => (sel.startsWith("meta") ? meta : kopf.find((l) => sel.includes('"' + l.attrs["data-design-schriften"] + '"')) || null),
    createElement: () => ({ attrs: {}, setAttribute(k, w) { this.attrs[k] = w; } }),
    attr, kopf, meta,
  };
}

test("Umschalten ohne Neuladen: Attribut, Statusleiste, Schriften nur einmal und nur fuer das Design", () => {
  const doc = falschesDokument();
  app.designAnwenden("neon", doc);
  assert.equal(doc.attr["data-design"], "neon");
  assert.equal(doc.meta.inhalt, "#0b0716");
  assert.equal(doc.kopf.length, 1);
  assert.match(doc.kopf[0].href, /Orbitron/);
  app.designAnwenden("neon", doc);
  assert.equal(doc.kopf.length, 1, "nicht doppelt laden");
  app.designAnwenden("klassisch", doc);
  assert.equal(doc.attr["data-design"], undefined);
  assert.equal(doc.meta.inhalt, "#17171A");
  assert.equal(doc.kopf.length, 1, "Klassisch laedt keine Schrift");
});

test("Kategoriefarben: in Klassisch unveraendert", () => {
  assert.equal(app.accentFor("movie"), "#C9A227");
  assert.equal(app.accentFor("comedy"), "#B5C22E");
  assert.equal(app.accentFor(undefined), "#C9A227");
});

test("Editorial: abgedunkelte Kategoriefarben mit mindestens 4:1 auf dem Papierton", () => {
  const lum = (h) => {
    const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = [1, 3, 5].map((i) => f(parseInt(h.slice(i, i + 2), 16) / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const kontrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const ed = app.DESIGNS.find((d) => d.key === "editorial");
  for (const [k, farbe] of Object.entries(ed.kategorieFarben)) assert.ok(kontrast(farbe, "#f3ede1") >= 4, k);
  assert.equal(Object.keys(ed.kategorieFarben).length, 8);
});

test("Die Zeile Design: vier Kacheln, die aktive markiert", () => {
  const html = renderToStaticMarkup(createElement(app.DesignEinstellung, { wahl: "neon", onAendern() {} }));
  assert.equal((html.match(/aria-pressed=/g) || []).length, 4);
  assert.match(html, /aria-pressed="true"[^>]*>.*Neon Arcade/);
  for (const d of ["Klassisch", "Editorial", "Neon Arcade", "Aurora Glass"]) assert.ok(html.includes(d));
});

test("Aurora: Milchglas nur auf den Blaettern, nicht auf Listenzeilen", () => {
  assert.match(INDEX, /html\[data-design="aurora"\] \.blatt-rein/);
  assert.ok(!/aurora"\][^{]*\.listen-eintrag[^{]*\{[^}]*backdrop/.test(INDEX));
});
