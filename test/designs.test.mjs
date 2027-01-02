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

const GEPRUEFT = [
  "DESIGNS", "designLesen", "designAnwenden", "einstellungDesignText", "DesignEinstellung", "accentFor",
  "designKopfbilderLesen", "designKopfbildUrls", "rangZahlText", "roemischeZahl", "japanischeZahl", "teilchenListe",
];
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

test("Acht Designs, Klassisch ist die Vorgabe; Unbekanntes und das entfernte Neon fallen auf Klassisch", () => {
  assert.deepEqual(app.DESIGNS.map((d) => d.key), ["klassisch", "editorial", "aurora", "winter", "dorf", "mauer", "pfad", "comic"]);
  assert.equal(app.designLesen(null), "klassisch");
  assert.equal(app.designLesen("quatsch"), "klassisch");
  assert.equal(app.designLesen("neon"), "klassisch");
  assert.equal(app.einstellungDesignText("aurora"), "Aurora Glass");
  assert.deepEqual(
    app.DESIGNS.filter((d) => d.kopf).map((d) => d.label),
    ["Winterburg", "Ninja-Dorf", "Letzte Mauer", "Himmelstempel", "Heldencomic"]
  );
});

test("Neon ist ganz entfernt: keine Variablen, keine Schriften, kein Eintrag", () => {
  assert.ok(!/data-design="neon"/.test(INDEX));
  assert.ok(!/Orbitron|Space\+Grotesk/.test(INDEX));
  assert.ok(!/Neon Arcade/.test(QUELLE));
  assert.ok(!/key: "neon"/.test(QUELLE));
});

test("Klassisch setzt keine einzige Variable — nur die drei neuen Designs tun das", () => {
  const selektoren = [...INDEX.matchAll(/^\s*(html\[data-design="([a-z]+)"\])\s*\{/gm)].map((m) => m[2]);
  assert.deepEqual(selektoren, ["editorial", "aurora", "winter", "dorf", "mauer", "pfad", "comic"]);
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
  app.designAnwenden("winter", doc);
  assert.equal(doc.attr["data-design"], "winter");
  assert.equal(doc.meta.inhalt, "#07090c");
  assert.equal(doc.kopf.length, 1);
  assert.equal(doc.kopf[0].href, "/designs/winter/design.css");
  app.designAnwenden("winter", doc);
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

test("Eine Akzentfarbe je Design — nur Klassisch behaelt die Kategoriefarben", () => {
  const lum = (h) => {
    const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = [1, 3, 5].map((i) => f(parseInt(h.slice(i, i + 2), 16) / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const kontrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const ed = app.DESIGNS.find((d) => d.key === "editorial");
  // Editorial: die eine Farbe hebt sich mit mindestens 4:1 vom Papierton ab.
  assert.ok(kontrast(ed.akzent, "#f3ede1") >= 4, ed.akzent);
  for (const d of app.DESIGNS) {
    if (d.key === "klassisch") { assert.equal(d.akzent, null); continue; }
    assert.match(d.akzent, /^#[0-9a-f]{6}$/, d.key);
    assert.equal(d.kategorieFarben, null, d.key);
  }
  // Im Quelltext: accentFor liefert ausserhalb von Klassisch nur die Farbe des Designs.
  assert.match(QUELLE, /if \(design && design\.akzent\) return design\.akzent;\s*return CATEGORY_COLORS\[category\] \|\| "#C9A227";/);
  // "Alle" in der Statistik: Akzent des Designs, in Klassisch das bisherige Gold.
  assert.match(QUELLE, /const farbe = accentFor\(b\.key === "all" \? null : b\.key\);/);
  assert.equal(app.accentFor(null), "#C9A227");
});

test("Statistik: wischbare Zeile am Handy (nicht in Klassisch/Klassisch), Regale ohne Auswahlfeld", () => {
  assert.match(QUELLE, /wischbar=\{!istDesktop && !\(layout === "klassisch" && design === "klassisch"\)\}/);
  assert.match(QUELLE, /\{!\(mitStart && \(activeTab === "start" \|\| activeTab === "stats" \|\| showExport\)\) && \(/);
  assert.match(QUELLE, /\.start-seite \.wisch-reihe, \.stat-chips-wisch \{\s*--rand: max\(20px, calc\(\(100vw - 680px\) \/ 2\)\);/);
});

test("Die Zeile Design: acht Kacheln, die aktive markiert", () => {
  const html = renderToStaticMarkup(createElement(app.DesignEinstellung, { wahl: "mauer", onAendern() {} }));
  assert.equal((html.match(/aria-pressed=/g) || []).length, 8);
  assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1);
  assert.match(html, /aria-pressed="true"[^>]*>.*Letzte Mauer/);
  for (const d of ["Klassisch", "Editorial", "Aurora Glass", "Winterburg", "Ninja-Dorf", "Letzte Mauer", "Himmelstempel", "Heldencomic"]) {
    assert.ok(html.includes(d), d);
  }
});

const BILDER = [1, 2, 3].map((n) => ({ id: "b" + n, url: "https://bild.example/" + n + ".jpg" }));

test("Kopfbild je Design: Vorgabe ist das Bild des Designs, eigene Bilder zur Auswahl aus der Liste", () => {
  const props = { wahl: "winter", onAendern() {}, kopfbilder: BILDER, onKopfbildAendern() {} };
  let html = renderToStaticMarkup(createElement(app.DesignEinstellung, { ...props, kopfbildWahl: null }));
  assert.match(html, /Kopfbild für Winterburg/);
  assert.match(html, /aria-checked="true"[^>]*>Bild des Designs/);
  assert.ok(!html.includes("bild.example"), "ohne eigene Wahl keine Vorschaubilder");
  html = renderToStaticMarkup(createElement(app.DesignEinstellung, { ...props, kopfbildWahl: { art: "eigen", bilder: [BILDER[0].url, BILDER[2].url] } }));
  assert.match(html, /aria-checked="true"[^>]*>Eigene Bilder/);
  assert.equal((html.match(/bild\.example/g) || []).length, 3);
  assert.match(html, /2 Bilder gewählt — sie wechseln sich ab/);
  // Klassisch, Editorial und Aurora zeigen die Liste wie bisher — ohne Wahl.
  html = renderToStaticMarkup(createElement(app.DesignEinstellung, { ...props, wahl: "aurora" }));
  assert.ok(!html.includes("Kopfbild für"));
  assert.match(html, /alle Bilder der Kopfbild-Liste/);
});

test("Kopfbild je Design: gespeicherter Stand wird gesaeubert; nur Bilder, die noch in der Liste stehen", () => {
  const roh = {
    winter: { art: "eigen", bilder: [BILDER[0].url, "javascript:x", BILDER[0].url, 5, " " + BILDER[1].url + " "] },
    klassisch: { art: "eigen", bilder: [BILDER[0].url] },
    neon: { art: "eigen", bilder: [] },
    dorf: { art: "quatsch" },
    mauer: "kaputt",
  };
  const rein = app.designKopfbilderLesen(roh);
  assert.deepEqual(rein, {
    winter: { art: "eigen", bilder: [BILDER[0].url, BILDER[1].url] },
    dorf: { art: "design", bilder: [] },
  });
  assert.deepEqual(app.designKopfbilderLesen("x"), {});
  assert.deepEqual(app.designKopfbilderLesen([1]), {});
  const liste = BILDER.map((b) => b.url);
  assert.deepEqual(app.designKopfbildUrls(rein, "winter", liste), [BILDER[0].url, BILDER[1].url]);
  // Ein inzwischen geloeschtes Bild faellt heraus; ohne Rest zeigt der Kopf das Bild des Designs.
  assert.deepEqual(app.designKopfbildUrls(rein, "winter", [BILDER[1].url]), [BILDER[1].url]);
  assert.equal(app.designKopfbildUrls(rein, "winter", []), null);
  assert.equal(app.designKopfbildUrls(rein, "dorf", liste), null);
  assert.equal(app.designKopfbildUrls(rein, "pfad", liste), null);
});

test("Kopfbild je Design: mit im Backup und beim Import uebernommen", () => {
  assert.match(QUELLE, /designKopfbilder,\n\s*\/\* Die Liste "Abgebrochen"/);
  assert.match(QUELLE, /const designKopfImport = designKopfbilderLesen\(parsed && parsed\.designKopfbilder\);/);
  assert.match(QUELLE, /designKopfbilderLesen\(\{ \.\.\.alt, \.\.\.designKopfNeu \}\)/);
});

test("Rangzahlen: roemisch in Winterburg, japanisch im Ninja-Dorf, sonst Ziffern", () => {
  assert.deepEqual([1, 4, 9, 14, 40, 49, 50].map(app.roemischeZahl), ["I", "IV", "IX", "XIV", "XL", "XLIX", "L"]);
  assert.deepEqual([1, 10, 11, 20, 21, 99].map(app.japanischeZahl), ["一", "十", "十一", "二十", "二十一", "九十九"]);
  assert.equal(app.rangZahlText(3, "roemisch"), "III");
  assert.equal(app.rangZahlText(51, "roemisch"), "51");
  assert.equal(app.rangZahlText(7, "japanisch"), "七");
  assert.equal(app.rangZahlText(100, "japanisch"), "100");
  assert.equal(app.rangZahlText(7, null), "7");
});

test("Teilchen im Kopf: so viele wie im Prototyp, nur transform/opacity", () => {
  assert.equal(app.teilchenListe("schnee").length, 46);
  assert.equal(app.teilchenListe("laub").length, 13);
  assert.equal(app.teilchenListe("glut").length, 30);
  assert.equal(app.teilchenListe("blaetter").length, 13);
  assert.deepEqual(app.teilchenListe("schnee"), app.teilchenListe("schnee"), "fest, nicht bei jedem Aufruf neu");
  assert.match(QUELLE, /@keyframes teilchen-fall \{ to \{ transform: translate\(var\(--dx\), 860px\) rotate\(var\(--rt\)\); \} \}/);
  assert.match(QUELLE, /@media \(prefers-reduced-motion: reduce\) \{ \.kopf-teilchen \{ display: none; \} \}/);
  assert.match(QUELLE, /\.kopf-teilchen\.angehalten i \{ animation-play-state: paused; \}/);
});

test("Aurora: Milchglas nur auf den Blaettern, nicht auf Listenzeilen", () => {
  assert.match(INDEX, /html\[data-design="aurora"\] \.blatt-rein/);
  assert.ok(!/aurora"\][^{]*\.listen-eintrag[^{]*\{[^}]*backdrop/.test(INDEX));
});
