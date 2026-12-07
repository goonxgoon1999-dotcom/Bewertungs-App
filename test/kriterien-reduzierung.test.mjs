/**
 * Tests fuer die Reduzierung der Kriterien bei Film, Serie, Anime und
 * Adult Animation von sieben auf vier.
 *
 * Wie in den uebrigen Tests wird src/App.jsx im Original geprueft:
 * uebersetzt, um eine Ausfuhrliste ergaenzt, geladen. Formular und
 * Detailansicht werden mit renderToStaticMarkup wirklich gerendert.
 *
 * Die Zusagen:
 *
 *   1. Vier Kriterien mit 50/20/20/10 %, verrechnet aus den sieben
 *      gespeicherten Feldern nach genau der vorgegebenen Formel.
 *   2. Endnote = 75 % Kriterien-Note + 25 % Bauchgefuehl — unveraendert.
 *   3. Bestehende Bewertungen (sieben Einzelwerte) werden beim Rechnen
 *      verrechnet, nicht ueberschrieben; das gilt je Staffel genauso.
 *   4. Ein Schieber schreibt seinen Wert in alle Felder seines
 *      Kriteriums; die Verrechnung ergibt dann genau diesen Wert.
 *   5. Anime/Adult Animation: nur die Beschriftung weicht ab.
 *   6. Kinderserien, Dokus, Sitcoms/Comedy und Spiele bleiben
 *      unveraendert.
 *   7. Formular und Detailansicht zeigen die vier neuen Kriterien.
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
  "criteriaFor",
  "speicherFelder",
  "kriteriumWert",
  "kriteriumSetzen",
  "computeCriteriaScore",
  "computeFinalScore",
  "entryScore",
  "entryCriteriaScore",
  "entryKriteriumWert",
  "isValuesComplete",
  "emptyValues",
  "RatingForm",
  "DetailView",
  "ELO_START",
];

async function ladeLogik() {
  const quelle = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  const { code } = await transform(quelle, { loader: "jsx", format: "esm" });
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-kriterien-"));
  const datei = join(verzeichnis, "kriterien.mjs");
  const projekt = new URL("../node_modules/", import.meta.url).href;
  const mitPfaden = code.replace(
    /from\s+"(react[^"]*)"/g,
    (_, name) => 'from "' + projekt + name + '/index.js"'
  );
  await writeFile(datei, mitPfaden + "\nexport { " + GEPRUEFT.join(", ") + " };\n");
  return await import(pathToFileURL(datei).href);
}

const app = await ladeLogik();

const nah = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

function text(markup) {
  return markup.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

/* Die Formel aus der Vorgabe, hier bewusst noch einmal ausgeschrieben. */
function erwarteteKriteriennote(v) {
  const storyCharaktere = (v.story * 25 + v.charaktere * 20) / 45;
  const unterhaltungWirkung = (v.unterhaltung * 15 + v.emotion * 15) / 30;
  const schauspiel = v.schauspiel;
  const inszenierung = (v.inszenierung * 10 + v.sound * 5) / 15;
  return storyCharaktere * 0.5 + unterhaltungWirkung * 0.2 + schauspiel * 0.2 + inszenierung * 0.1;
}

/* Die alte Formel mit sieben Kriterien — nur zum Gegenueberstellen. */
function alteKriteriennote(v) {
  return v.story * 0.25 + v.charaktere * 0.2 + v.unterhaltung * 0.15 + v.emotion * 0.15 +
    v.inszenierung * 0.1 + v.schauspiel * 0.1 + v.sound * 0.05;
}

const AV = ["movie", "series", "anime", "adultanim"];

const BESTAND = { story: 9, charaktere: 7, unterhaltung: 8.5, emotion: 6, inszenierung: 7.5, schauspiel: 8, sound: 9.5 };

/* ---------------------------------------------------------------- */

test("Film/Serie/Anime/Adult Animation: vier Kriterien mit 50/20/20/10 %", () => {
  for (const cat of AV) {
    const k = app.criteriaFor(cat);
    assert.equal(k.length, 4, cat);
    assert.deepEqual(k.map((c) => c.weight), [0.5, 0.2, 0.2, 0.1], cat);
    assert.ok(nah(k.reduce((s, c) => s + c.weight, 0), 1), cat);
    // Gespeichert wird weiterhin in den sieben bisherigen Feldern.
    assert.deepEqual(
      [...app.speicherFelder(cat)].sort(),
      ["charaktere", "emotion", "inszenierung", "schauspiel", "sound", "story", "unterhaltung"],
      cat
    );
  }
  assert.deepEqual(app.criteriaFor("movie").map((c) => c.label),
    ["Story & Charaktere", "Unterhaltung & Wirkung", "Schauspiel", "Inszenierung"]);
  assert.deepEqual(app.criteriaFor("series").map((c) => c.label),
    ["Story & Charaktere", "Unterhaltung & Wirkung", "Schauspiel", "Inszenierung"]);
});

test("Anime und Adult Animation: nur die Beschriftung weicht ab", () => {
  for (const cat of ["anime", "adultanim"]) {
    assert.deepEqual(app.criteriaFor(cat).map((c) => c.label),
      ["Story & Charaktere", "Unterhaltung & Wirkung", "Synchronstimme", "Animation"], cat);
    assert.deepEqual(
      app.criteriaFor(cat).map((c) => [c.key, c.weight, c.teile]),
      app.criteriaFor("movie").map((c) => [c.key, c.weight, c.teile]),
      cat
    );
    assert.equal(app.computeCriteriaScore(BESTAND, cat), app.computeCriteriaScore(BESTAND, "movie"));
  }
});

test("Die Kriterien-Note folgt exakt der vorgegebenen Formel", () => {
  // Viele Zufallswerte auf der 0,1-Stufe der Schieber.
  let saat = 42;
  const wuerfel = () => ((saat = (saat * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 2000; i++) {
    const v = {};
    for (const key of app.speicherFelder("movie")) v[key] = Math.round(wuerfel() * 100) / 10;
    const erwartet = Math.round(erwarteteKriteriennote(v) * 100) / 100;
    for (const cat of AV) assert.equal(app.computeCriteriaScore(v, cat), erwartet, JSON.stringify(v));
  }
});

test("Endnote = 75 % Kriterien-Note + 25 % Bauchgefuehl — unveraendert", () => {
  const kn = app.computeCriteriaScore(BESTAND, "movie");
  assert.equal(app.computeFinalScore(BESTAND, 8, "movie"), Math.round((0.75 * kn + 0.25 * 8) * 100) / 100);
});

test("Stichprobe: bestehende Bewertung alt gegen neu", () => {
  const alt = Math.round(alteKriteriennote(BESTAND) * 100) / 100;
  const neu = app.computeCriteriaScore(BESTAND, "movie");
  assert.equal(alt, 7.85);
  assert.equal(neu, 7.92);
  // Endnote mit Bauchgefuehl 8: vorher 7,89, jetzt 7,94.
  assert.equal(Math.round((0.75 * alt + 0.25 * 8) * 100) / 100, 7.89);
  const eintrag = { id: "x", title: "Beispiel", values: { ...BESTAND }, personal: 8, seasons: [], elo: app.ELO_START, duels: 0 };
  assert.equal(app.entryScore(eintrag, "movie"), 7.94);
  // Die gespeicherten Werte werden dabei nicht angefasst.
  assert.deepEqual(eintrag.values, BESTAND);
});

test("Gleichmaessige Bewertung: alte und neue Note sind identisch", () => {
  const v = {};
  for (const key of app.speicherFelder("movie")) v[key] = 8.3;
  assert.equal(app.computeCriteriaScore(v, "movie"), 8.3);
});

test("Staffeln: jede Staffel wird aus ihren sieben Werten neu verrechnet", () => {
  const s1 = { ...BESTAND };
  const s2 = { story: 6, charaktere: 8, unterhaltung: 7, emotion: 9, inszenierung: 5, schauspiel: 6.5, sound: 7 };
  const eintrag = {
    id: "s", title: "Serie", values: {}, personal: null, elo: app.ELO_START, duels: 0,
    seasons: [
      { seasonNumber: 1, values: s1, personal: 8, weight: 1 },
      { seasonNumber: 2, values: s2, personal: 7, weight: 1 },
    ],
  };
  for (const cat of ["series", "anime", "adultanim"]) {
    const n1 = Math.round((0.75 * (Math.round(erwarteteKriteriennote(s1) * 100) / 100) + 0.25 * 8) * 100) / 100;
    const n2 = Math.round((0.75 * (Math.round(erwarteteKriteriennote(s2) * 100) / 100) + 0.25 * 7) * 100) / 100;
    assert.equal(app.entryScore(eintrag, cat), Math.round(((n1 + n2) / 2) * 100) / 100, cat);
  }
});

test("Ein Schieber schreibt in alle Felder seines Kriteriums", () => {
  let v = app.emptyValues("movie");
  assert.equal(app.isValuesComplete(v, "movie"), false);
  const werte = [8.4, 7.1, 9, 6.6];
  app.criteriaFor("movie").forEach((c, i) => { v = app.kriteriumSetzen(v, c, werte[i]); });
  assert.equal(app.isValuesComplete(v, "movie"), true);
  assert.equal(v.story, 8.4);
  assert.equal(v.charaktere, 8.4);
  assert.equal(v.unterhaltung, 7.1);
  assert.equal(v.emotion, 7.1);
  assert.equal(v.schauspiel, 9);
  assert.equal(v.inszenierung, 6.6);
  assert.equal(v.sound, 6.6);
  app.criteriaFor("movie").forEach((c, i) => assert.ok(nah(app.kriteriumWert(v, c), werte[i]), c.label));
  assert.equal(app.computeCriteriaScore(v, "movie"),
    Math.round((8.4 * 0.5 + 7.1 * 0.2 + 9 * 0.2 + 6.6 * 0.1) * 100) / 100);
});

test("Alte Bewertung bearbeiten: unberuehrte Kriterien behalten ihre Einzelwerte", () => {
  const c = app.criteriaFor("movie")[0];
  const neu = app.kriteriumSetzen(BESTAND, c, 8);
  assert.equal(neu.story, 8);
  assert.equal(neu.charaktere, 8);
  for (const key of ["unterhaltung", "emotion", "inszenierung", "schauspiel", "sound"]) {
    assert.equal(neu[key], BESTAND[key], key);
  }
});

test("Kinderserien, Dokus, Sitcoms/Comedy und Spiele bleiben unveraendert", () => {
  const erwartet = {
    kids: [["emotion", 0.2], ["charaktere", 0.2], ["unterhaltung", 0.2], ["story", 0.15], ["inszenierung", 0.15], ["sound", 0.1]],
    doku: [["emotion", 0.25], ["story", 0.2], ["charaktere", 0.15], ["inszenierung", 0.15], ["unterhaltung", 0.1], ["schauspiel", 0.1], ["sound", 0.05]],
    comedy: [["unterhaltung", 0.25], ["charaktere", 0.2], ["inszenierung", 0.15], ["emotion", 0.15], ["story", 0.1], ["schauspiel", 0.1], ["sound", 0.05]],
    game: [["gameplay", 0.25], ["story", 0.25], ["charaktere", 0.15], ["welt", 0.15], ["grafik", 0.1], ["sound", 0.05], ["wiederspielwert", 0.05]],
  };
  for (const [cat, liste] of Object.entries(erwartet)) {
    const k = app.criteriaFor(cat);
    assert.deepEqual(k.map((c) => [c.key, c.weight]), liste, cat);
    assert.ok(k.every((c) => !c.teile), cat + " hat keine zusammengesetzten Kriterien");
    assert.deepEqual(app.speicherFelder(cat), liste.map(([key]) => key), cat);
    const v = {};
    let erwarteteNote = 0;
    liste.forEach(([key, w], i) => { v[key] = 5 + i * 0.7; erwarteteNote += v[key] * w; });
    assert.equal(app.computeCriteriaScore(v, cat), Math.round(erwarteteNote * 100) / 100, cat);
  }
});

test("Bewertungsformular: vier Kriterien-Schieber plus Bauchgefuehl", () => {
  for (const cat of AV) {
    const html = renderToStaticMarkup(createElement(app.RatingForm, {
      category: cat, categoryLabel: "X", initialTitle: "T", onSave() {}, onCancel() {},
    }));
    const schieber = (html.match(/type="range"/g) || []).length;
    assert.equal(schieber, 5, cat + ": 4 Kriterien + Bauchgefuehl");
    const t = text(html);
    for (const c of app.criteriaFor(cat)) assert.ok(t.includes(c.label), cat + ": " + c.label);
    for (const alt of ["Story & Drehbuch", "Soundtrack / Sounddesign", "Emotion & Wirkung"]) {
      assert.ok(!t.includes(alt), cat + ": altes Kriterium " + alt + " steht noch da");
    }
  }
});

test("Formular mit alter Bewertung zeigt die verrechneten Werte", () => {
  const html = text(renderToStaticMarkup(createElement(app.RatingForm, {
    category: "movie", categoryLabel: "Film", initialTitle: "T",
    initialValues: BESTAND, initialPersonal: 8, onSave() {}, onCancel() {},
  })));
  // Story & Charaktere (9*25 + 7*20)/45 = 8,11 -> "8.1"; Inszenierung (7,5*10+9,5*5)/15 = 8,17 -> "8.2"
  assert.ok(/Story & Charaktere 50% 8\.1/.test(html), html.slice(0, 400));
  assert.ok(/Unterhaltung & Wirkung 20% 7\.3/.test(html));
  assert.ok(/Schauspiel 20% 8\.0/.test(html));
  assert.ok(/Inszenierung 10% 8\.2/.test(html));
});

test("Detailansicht: vier neue Kriterien mit verrechnetem Wert", () => {
  const eintrag = { id: "x", category: "anime", title: "Beispiel", poster: "", values: { ...BESTAND }, personal: 8, seasons: [], elo: app.ELO_START, duels: 0, siege: 0, watchCount: 1 };
  const t = text(renderToStaticMarkup(createElement(app.DetailView, {
    entry: eintrag, category: "anime", singular: "Anime", busy: false,
    onBack() {}, onEdit() {}, onDelete() {}, onSaveAngaben() {},
    onSaveWatchCount() {}, onAmSchauen() {}, onEloZuruecksetzen() {}, onVerrechnen() {},
  })));
  for (const label of ["Story & Charaktere", "Unterhaltung & Wirkung", "Synchronstimme", "Animation"]) {
    assert.ok(t.includes(label), label);
  }
  assert.ok(t.includes("8.1") && t.includes("7.3") && t.includes("8.2"), t);
  assert.ok(!t.includes("Soundtrack"), "altes Kriterium steht noch da");
  const kn = app.entryKriteriumWert(eintrag, app.criteriaFor("anime")[0]);
  assert.ok(nah(kn, (9 * 25 + 7 * 20) / 45));
});
