/**
 * Tests fuer die Zeichen der Rang-Stufen in src/App.jsx.
 *
 * Wie in app-logik.test.mjs wird die Datei im Original geprueft und
 * nicht als Kopie: uebersetzt, um eine Ausfuhrliste ergaenzt, geladen.
 * Gerendert wird hier allerdings — die Zeichen sind Komponenten, also
 * werden sie mit react-dom/server zu Markup gemacht und dieses geprueft.
 *
 * Alle acht Stufen tragen dasselbe Sechseck-Schild (Grundform aus dem
 * Prototyp) mit dem Verlauf ihrer Stufe; unterscheiden tun sie sich in
 * Winkeln, Rahmen, Stern, Stein, Lorbeer und Krone. Eine Stufe ohne
 * Eintrag faellt auf das schlichte Schild in ihrer Farbe zurueck.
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
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const GEPRUEFT = ["RAENGE", "RANG_SCHILDE", "RangIcon", "RangChip"];

async function ladeRang() {
  const quelle = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  const { code } = await transform(quelle, { loader: "jsx", format: "esm" });
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-rang-"));
  const datei = join(verzeichnis, "rang.mjs");

  /* Die uebersetzte Datei liegt ausserhalb des Projekts, `react` waere
     von dort nicht auffindbar — deshalb zeigen die Importe auf den
     echten Pfad im Projekt. */
  const projekt = new URL("../node_modules/", import.meta.url).href;
  const mitPfaden = code.replace(
    /from\s+"(react[^"]*)"/g,
    (_, name) => 'from "' + projekt + name + '/index.js"'
  );

  await writeFile(datei, mitPfaden + "\nexport { " + GEPRUEFT.join(", ") + " };\n");
  return import(pathToFileURL(datei).href);
}

const rang = await ladeRang();
const { RAENGE, RANG_SCHILDE, RangIcon, RangChip } = rang;

/** Das Markup eines Zeichens — ohne die Groessenangaben im Stil. */
function markup(element) {
  return renderToStaticMarkup(element);
}

/** Nur die Zeichnung: alles zwischen den svg-Tags. */
function zeichnung(m) {
  const treffer = m.match(/<svg[^>]*>([\s\S]*)<\/svg>/);
  return treffer ? treffer[1] : "";
}

const SCHILD = "M12 1 23 7v13l-11 6L1 20V7z";
const STERN = "m12 7 2 4.5 5 .5-3.700 3.300 1.100 4.900L12 17.600 7.600 20.200l1.100-4.900L5 12l5-.5z";
const bild = (key) => markup(React.createElement(RangIcon, { stufe: RAENGE.find((r) => r.key === key) }));
/** Winkel: die Pfade "Mx y L12 y' Lx y" (je zwei — Kante und Licht). */
const winkel = (m) => (m.match(/d="M[\d.]+ [\d.]+ L12 [\d.]+ L[\d.]+ [\d.]+"/g) || []).length / 2;

test("Alle acht Stufen: dasselbe Sechseck-Schild mit dem Verlauf ihrer Stufe", () => {
  const verlauf = {
    kupfer: ["#e0a077", "#9a5a33"], bronze: ["#cf9257", "#7b4a20"], silber: ["#f2f4f6", "#909aa3"],
    gold: ["#ffe9a3", "#c08f1e"], platin: ["#eafaff", "#74b9cc"], smaragd: ["#6fe3a5", "#14764a"],
    diamant: ["#e2d1ff", "#6f42b8"], champion: ["#ff9b7d", "#9b1616"],
  };
  assert.deepEqual(RAENGE.map((r) => r.key), Object.keys(verlauf));
  assert.deepEqual(Object.keys(RANG_SCHILDE), Object.keys(verlauf));
  for (const [key, [hell, dunkel]] of Object.entries(verlauf)) {
    const m = bild(key);
    assert.equal(m.split('d="' + SCHILD + '"').length - 1, 2, key); // Kante + Flaeche
    assert.match(m, new RegExp('stop-color="' + hell + '"'), key);
    assert.match(m, new RegExp('stop-color="' + dunkel + '"'), key);
    assert.doesNotMatch(m, /👑|crown/i, key);
  }
});

test("Kupfer 1 Winkel, Bronze 2, Silber 3; ab Gold ein Rahmen", () => {
  assert.equal(winkel(bild("kupfer")), 1);
  assert.equal(winkel(bild("bronze")), 2);
  assert.equal(winkel(bild("silber")), 3);
  const rahmen = 'd="M12 3.9 20.5 8.6v10.2L12 23.5 3.5 18.8V8.6z"';
  for (const key of ["kupfer", "bronze", "silber"]) assert.ok(!bild(key).includes(rahmen), key);
  for (const key of ["gold", "platin", "smaragd", "diamant", "champion"]) assert.ok(bild(key).includes(rahmen), key);
});

test("Platin Stern und zwei Punkte, Smaragd dazu Stein, Diamant dazu Lorbeer, Champion dazu Krone", () => {
  const stern = (m) => m.includes('d="' + STERN + '"');
  const punkte = (m) => (m.match(/<circle /g) || []).length;
  const stein = (m) => /d="M12-[\d.]+ [\d.]+-?[\d.]+ 12 [\d.]+ [\d.]+-?[\d.]+z"/.test(m);
  const lorbeer = (m) => (m.match(/<ellipse /g) || []).length === 4;
  const krone = (m) => m.includes('d="M6.6 2.7 5.7-3.5');
  const erwartet = {
    gold: [false, 0, false, false, false], platin: [true, 2, false, false, false],
    smaragd: [true, 2, true, false, false], diamant: [true, 2, true, true, false],
    champion: [true, 2, true, true, true],
  };
  for (const [key, e] of Object.entries(erwartet)) {
    const m = bild(key);
    assert.deepEqual([stern(m), punkte(m), stein(m), lorbeer(m), krone(m)], e, key);
    assert.equal(winkel(m), key === "gold" ? 3 : 0, key);
  }
});

test("Alle acht Zeichen sind voneinander verschieden", () => {
  const ohneId = (m) => m.replace(/rang-verlauf-[^"#)]+/g, "ID");
  const gesehen = new Set(RAENGE.map((r) => ohneId(bild(r.key)).replace(/#[0-9a-f]{6}/g, "")));
  assert.equal(gesehen.size, RAENGE.length);
});

test("Die Groesse ist die Hoehe des Schildes; Stein, Krone und Lorbeer ragen ohne Platz darueber", () => {
  const m = markup(React.createElement(RangIcon, { stufe: RAENGE[0], groesse: 27 }));
  assert.match(m, /viewBox="-1.5 -6 27 35.5"/);
  assert.match(m, /width:27px;height:35.5px;margin-top:-6px;margin-bottom:-2.5px;margin-left:-1.5px;margin-right:-1.5px/);
});

test("Eine Stufe ohne Eintrag: schlichtes Schild in ihrer Farbe", () => {
  for (const stufe of [{ key: "titan", farbe: "#123456" }, {}, null, undefined]) {
    const m = markup(React.createElement(RangIcon, { stufe }));
    assert.ok(m.includes('d="' + SCHILD + '"'));
    assert.equal(winkel(m), 0);
    assert.ok(!m.includes("<circle"));
  }
  assert.match(markup(React.createElement(RangIcon, { stufe: { key: "titan", farbe: "#123456" } })), /stop-color="#123456"/);
});

test("Zwei Schilde auf einer Seite haben verschiedene Verlaufs-IDs", () => {
  const m = markup(React.createElement("div", null,
    React.createElement(RangIcon, { stufe: RAENGE[0] }), React.createElement(RangIcon, { stufe: RAENGE[1] })));
  const ids = [...m.matchAll(/<linearGradient id="([^"]+)"/g)].map((x) => x[1]);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  for (const id of ids) assert.ok(m.includes('fill="url(#' + id + ')"'), id);
});

test("Der Chip zeigt das Schild, keine Krone mehr als Zeichen der Stufe", () => {
  const m = markup(React.createElement(RangChip, { xp: 0, onClick: () => {} }));
  assert.match(m, /class="rang-schild"/);
  assert.match(m, />Kupfer<\/button>/);
  // Hoehe und Grundlinie wie frueher: das Schild belegt 14 px im Fluss.
  assert.match(m, /padding:5px 12px 5px 10px/);
  assert.match(m, /<span style="position:relative;display:block;flex-shrink:0;width:15.1\d*px;height:14px"><span style="position:absolute;left:0;top:-1.5px"><svg class="rang-schild"/);
});
