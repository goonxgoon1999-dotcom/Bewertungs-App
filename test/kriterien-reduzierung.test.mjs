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
 *   6. Dokus und Sitcoms/Comedy bleiben unveraendert. Kinderserien
 *      (6 -> 4) und Spiele (7 -> 4) folgen demselben Prinzip; dort
 *      entfaellt je ein Feld ersatzlos (Animation & Optik bzw. Sound).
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

import { validateItem, validateSeasons } from "../api/_db.js";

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
  "entfalleneFelder",
  "ALL_CRITERIA_KEYS",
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

test("Dokus und Sitcoms/Comedy bleiben unveraendert", () => {
  const erwartet = {
    doku: [["emotion", 0.25], ["story", 0.2], ["charaktere", 0.15], ["inszenierung", 0.15], ["unterhaltung", 0.1], ["schauspiel", 0.1], ["sound", 0.05]],
    comedy: [["unterhaltung", 0.25], ["charaktere", 0.2], ["inszenierung", 0.15], ["emotion", 0.15], ["story", 0.1], ["schauspiel", 0.1], ["sound", 0.05]],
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

/* ---------------------------------------------------------------- *
 * Kinderserien (6 -> 4) und Spiele (7 -> 4)
 * ---------------------------------------------------------------- */

function kidsErwartet(v) {
  const storyCharaktere = (v.story * 15 + v.charaktere * 20) / 35;
  return v.emotion * 0.3 + v.unterhaltung * 0.25 + v.sound * 0.25 + storyCharaktere * 0.2;
}
function kidsAlt(v) {
  return v.story * 0.15 + v.charaktere * 0.2 + v.unterhaltung * 0.2 + v.emotion * 0.2 + v.inszenierung * 0.15 + v.sound * 0.1;
}
function gameErwartet(v) {
  const storyCharaktere = (v.story * 25 + v.charaktere * 15) / 40;
  const gameplayWiederspielwert = (v.gameplay * 25 + v.wiederspielwert * 5) / 30;
  return storyCharaktere * 0.5 + v.welt * 0.2 + gameplayWiederspielwert * 0.15 + v.grafik * 0.15;
}
function gameAlt(v) {
  return v.gameplay * 0.25 + v.story * 0.25 + v.charaktere * 0.15 + v.welt * 0.15 + v.grafik * 0.1 + v.sound * 0.05 + v.wiederspielwert * 0.05;
}

const KIDS_BESTAND = { story: 6, charaktere: 8, unterhaltung: 7.5, emotion: 9.5, inszenierung: 4, sound: 9 };
const GAME_BESTAND = { gameplay: 9, story: 7, charaktere: 8, welt: 9.5, grafik: 6, sound: 10, wiederspielwert: 5 };

test("Kinderserien: vier Kriterien 30/25/25/20, Animation & Optik entfaellt", () => {
  const k = app.criteriaFor("kids");
  assert.deepEqual(k.map((c) => [c.label, c.weight]), [
    ["Nostalgie / Wiedersehenswert", 0.3], ["Unterhaltung & Humor", 0.25],
    ["Intro & Musik", 0.25], ["Story & Charaktere", 0.2],
  ]);
  assert.deepEqual([...app.speicherFelder("kids")].sort(), ["charaktere", "emotion", "sound", "story", "unterhaltung"]);
  assert.deepEqual(app.entfalleneFelder("kids"), ["inszenierung"]);
});

test("Spiele: vier Kriterien 50/20/15/15, Sound entfaellt", () => {
  const k = app.criteriaFor("game");
  assert.deepEqual(k.map((c) => [c.label, c.weight]), [
    ["Story & Charaktere", 0.5], ["Welt", 0.2], ["Gameplay & Wiederspielwert", 0.15], ["Grafik", 0.15],
  ]);
  assert.deepEqual([...app.speicherFelder("game")].sort(), ["charaktere", "gameplay", "grafik", "story", "welt", "wiederspielwert"]);
  assert.deepEqual(app.entfalleneFelder("game"), ["sound"]);
});

test("Kinderserien und Spiele: Kriterien-Note folgt exakt der Formel", () => {
  let saat = 7;
  const wuerfel = () => ((saat = (saat * 1103515245 + 12345) % 2147483648) / 2147483648);
  const zufall = (keys) => Object.fromEntries(keys.map((k) => [k, Math.round(wuerfel() * 100) / 10]));
  for (let i = 0; i < 2000; i++) {
    const kv = zufall(["story", "charaktere", "unterhaltung", "emotion", "inszenierung", "sound"]);
    assert.equal(app.computeCriteriaScore(kv, "kids"), Math.round(kidsErwartet(kv) * 100) / 100, JSON.stringify(kv));
    const gv = zufall(["gameplay", "story", "charaktere", "welt", "grafik", "sound", "wiederspielwert"]);
    assert.equal(app.computeCriteriaScore(gv, "game"), Math.round(gameErwartet(gv) * 100) / 100, JSON.stringify(gv));
  }
});

test("Entfallene Felder zaehlen nicht mehr mit — egal welcher Wert", () => {
  for (const x of [0, 5, 10]) {
    assert.equal(app.computeCriteriaScore({ ...KIDS_BESTAND, inszenierung: x }, "kids"), app.computeCriteriaScore(KIDS_BESTAND, "kids"));
    assert.equal(app.computeCriteriaScore({ ...GAME_BESTAND, sound: x }, "game"), app.computeCriteriaScore(GAME_BESTAND, "game"));
  }
  const { inszenierung, ...ohne } = KIDS_BESTAND;
  assert.equal(app.isValuesComplete(ohne, "kids"), true, "neue Kinderserie ohne Animation & Optik ist vollstaendig");
  const { sound, ...ohneSound } = GAME_BESTAND;
  assert.equal(app.isValuesComplete(ohneSound, "game"), true, "neues Spiel ohne Sound ist vollstaendig");
  // Im CSV-Export bleiben die Spalten erhalten.
  assert.ok(app.ALL_CRITERIA_KEYS.includes("inszenierung") && app.ALL_CRITERIA_KEYS.includes("sound"));
});

test("Stichprobe Kinderserie und Spiel: alt gegen neu", () => {
  assert.equal(Math.round(kidsAlt(KIDS_BESTAND) * 100) / 100, 7.4);
  assert.equal(app.computeCriteriaScore(KIDS_BESTAND, "kids"), 8.4);
  const kind = { id: "k", title: "Kinderserie", values: { ...KIDS_BESTAND }, personal: 9, seasons: [], elo: app.ELO_START, duels: 0 };
  assert.equal(app.entryScore(kind, "kids"), 8.55);
  assert.deepEqual(kind.values, KIDS_BESTAND, "nichts ueberschrieben");

  assert.equal(Math.round(gameAlt(GAME_BESTAND) * 100) / 100, 7.98);
  assert.equal(app.computeCriteriaScore(GAME_BESTAND, "game"), 7.74);
  const spiel = { id: "g", title: "Spiel", values: { ...GAME_BESTAND }, personal: 8, seasons: [], elo: app.ELO_START, duels: 0 };
  assert.equal(app.entryScore(spiel, "game"), 7.81);
  assert.deepEqual(spiel.values, GAME_BESTAND, "nichts ueberschrieben");
});

test("Kinderserien-Staffeln werden je Staffel neu verrechnet", () => {
  const s2 = { story: 8, charaktere: 7, unterhaltung: 9, emotion: 6, inszenierung: 10, sound: 5 };
  const e = { id: "k", title: "K", values: {}, personal: null, elo: app.ELO_START, duels: 0, seasons: [
    { seasonNumber: 1, values: KIDS_BESTAND, personal: 9, weight: 1 },
    { seasonNumber: 2, values: s2, personal: 6, weight: 1 },
  ] };
  const n = (v, p) => Math.round((0.75 * (Math.round(kidsErwartet(v) * 100) / 100) + 0.25 * p) * 100) / 100;
  assert.equal(app.entryScore(e, "kids"), Math.round(((n(KIDS_BESTAND, 9) + n(s2, 6)) / 2) * 100) / 100);
});

test("Formular Kinderserie/Spiel: vier Kriterien-Schieber plus Bauchgefuehl", () => {
  for (const [cat, weg] of [["kids", "Animation & Optik"], ["game", "Sound"]]) {
    const html = renderToStaticMarkup(createElement(app.RatingForm, {
      category: cat, categoryLabel: "X", initialTitle: "T", onSave() {}, onCancel() {},
    }));
    assert.equal((html.match(/type="range"/g) || []).length, 5, cat);
    const t = text(html);
    for (const c of app.criteriaFor(cat)) assert.ok(t.includes(c.label), cat + ": " + c.label);
    assert.ok(!new RegExp("(^| )" + weg + " ").test(t.replace(/Musik & Sound/g, "")), cat + ": " + weg + " steht noch da");
  }
});

test("Server: neue Kinderserie/Spiel ohne entfallenes Feld wird angenommen", () => {
  const { inszenierung, ...kidsNeu } = KIDS_BESTAND;
  assert.deepEqual(validateItem({ title: "K", category: "kids", values: kidsNeu, personal: 8 }), []);
  assert.deepEqual(validateItem({ title: "K", category: "kids", values: { ...kidsNeu, inszenierung: null }, personal: 8 }), []);
  assert.deepEqual(validateSeasons([{ values: kidsNeu, personal: 8 }], "kids"), []);
  const { sound, ...gameNeu } = GAME_BESTAND;
  assert.deepEqual(validateItem({ title: "G", category: "game", values: gameNeu, personal: 8 }), []);
  // Alte Werte bleiben gueltig — und ungueltige werden weiter abgelehnt.
  assert.deepEqual(validateItem({ title: "K", category: "kids", values: KIDS_BESTAND, personal: 8 }), []);
  assert.ok(validateItem({ title: "K", category: "kids", values: { ...kidsNeu, inszenierung: 11 }, personal: 8 }).length);
  // Die uebrigen Felder bleiben Pflicht.
  const { story, ...ohneStory } = kidsNeu;
  assert.ok(validateItem({ title: "K", category: "kids", values: ohneStory, personal: 8 }).length);
  // Film: Sound bleibt Pflicht (nur Kinderserien und Spiele betroffen).
  const film = { story: 8, charaktere: 8, unterhaltung: 8, emotion: 8, inszenierung: 8, schauspiel: 8 };
  assert.ok(validateItem({ title: "F", category: "movie", values: film, personal: 8 }).length);
});
