/**
 * Tests fuer die Kriterien von Film, Serie, Anime, Adult Animation,
 * Kinderserien und Spielen (aktueller Stand: 2 / 2 / 3 Kriterien).
 *
 * Wie in den uebrigen Tests wird src/App.jsx im Original geprueft:
 * uebersetzt, um eine Ausfuhrliste ergaenzt, geladen. Formular und
 * Detailansicht werden mit renderToStaticMarkup wirklich gerendert.
 *
 * Die Zusagen:
 *
 *   1. Film/Serie/Anime/Adult Animation: Story & Charaktere 60 %,
 *      Schauspiel & Inszenierung 40 %; Unterhaltung und Emotion zaehlen
 *      nicht mehr. Anime/Adult Animation: "Synchronstimme & Animation".
 *   2. Spiele: Story & Charaktere 70 %, Welt & Grafik 30 %; Gameplay,
 *      Wiederspielwert und Sound zaehlen nicht mehr.
 *   3. Kinderserien: Nostalgie 40 %, Unterhaltung & Humor 30 %, Intro &
 *      Musik 30 %; Story, Charaktere und Animation & Optik zaehlen nicht.
 *   4. Endnote = 75 % Kriterien-Note + 25 % Bauchgefuehl — unveraendert.
 *   5. Bestehende Bewertungen werden beim Rechnen verrechnet, nicht
 *      ueberschrieben; das gilt je Staffel genauso.
 *   6. Ein Schieber schreibt seinen Wert in alle Felder seines
 *      Kriteriums; leere entfallene Felder bekommen beim Speichern den
 *      Mittelwert der Schieber, gespeicherte bleiben stehen.
 *   7. Dokus und Sitcoms/Comedy bleiben unveraendert.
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
  "mitKonsistenzFeldern",
  "schnellBewertungWerte",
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

/* Die Formeln aus der Vorgabe, hier bewusst noch einmal ausgeschrieben. */
function avErwartet(v) {
  const storyCharaktere = (v.story * 25 + v.charaktere * 20) / 45;
  const schauspielInszenierung = (v.schauspiel * 10 + v.inszenierung * 10 + v.sound * 5) / 25;
  return storyCharaktere * 0.6 + schauspielInszenierung * 0.4;
}
function gameErwartet(v) {
  const storyCharaktere = (v.story * 25 + v.charaktere * 15) / 40;
  const weltGrafik = (v.welt * 20 + v.grafik * 15) / 35;
  return storyCharaktere * 0.7 + weltGrafik * 0.3;
}
function kidsErwartet(v) {
  return v.emotion * 0.4 + v.unterhaltung * 0.3 + v.sound * 0.3;
}
const r2 = (x) => Math.round(x * 100) / 100;

const BESTAND = { story: 9, charaktere: 7, unterhaltung: 8.5, emotion: 6, inszenierung: 7.5, schauspiel: 8, sound: 9.5 };
const KIDS_BESTAND = { story: 6, charaktere: 8, unterhaltung: 7.5, emotion: 9.5, inszenierung: 4, sound: 9 };
const GAME_BESTAND = { gameplay: 9, story: 7, charaktere: 8, welt: 9.5, grafik: 6, sound: 10, wiederspielwert: 5 };

/* ---------------------------------------------------------------- */

test("Film/Serie/Anime/Adult Animation: zwei Kriterien 60/40", () => {
  for (const cat of AV) {
    const k = app.criteriaFor(cat);
    assert.deepEqual(k.map((c) => c.weight), [0.6, 0.4], cat);
    assert.deepEqual([...app.speicherFelder(cat)].sort(), ["charaktere", "inszenierung", "schauspiel", "sound", "story"], cat);
    assert.deepEqual(app.entfalleneFelder(cat), ["unterhaltung", "emotion"], cat);
  }
  for (const cat of ["movie", "series"]) {
    assert.deepEqual(app.criteriaFor(cat).map((c) => c.label), ["Story & Charaktere", "Schauspiel & Inszenierung"]);
  }
  for (const cat of ["anime", "adultanim"]) {
    assert.deepEqual(app.criteriaFor(cat).map((c) => c.label), ["Story & Charaktere", "Synchronstimme & Animation"]);
    assert.deepEqual(
      app.criteriaFor(cat).map((c) => [c.key, c.weight, c.teile]),
      app.criteriaFor("movie").map((c) => [c.key, c.weight, c.teile]),
      cat + ": nur die Beschriftung weicht ab"
    );
  }
});

test("Spiele: zwei Kriterien 70/30", () => {
  assert.deepEqual(app.criteriaFor("game").map((c) => [c.label, c.weight]), [["Story & Charaktere", 0.7], ["Welt & Grafik", 0.3]]);
  assert.deepEqual([...app.speicherFelder("game")].sort(), ["charaktere", "grafik", "story", "welt"]);
  assert.deepEqual(app.entfalleneFelder("game"), ["gameplay", "wiederspielwert", "sound"]);
});

test("Kinderserien: drei Kriterien 40/30/30", () => {
  assert.deepEqual(app.criteriaFor("kids").map((c) => [c.label, c.weight]), [
    ["Nostalgie / Wiedersehenswert", 0.4], ["Unterhaltung & Humor", 0.3], ["Intro & Musik", 0.3],
  ]);
  assert.deepEqual([...app.speicherFelder("kids")].sort(), ["emotion", "sound", "unterhaltung"]);
  assert.deepEqual(app.entfalleneFelder("kids"), ["story", "charaktere", "inszenierung"]);
});

test("Kriterien-Note folgt in allen sechs Kategorien exakt der Formel", () => {
  let saat = 42;
  const wuerfel = () => ((saat = (saat * 1103515245 + 12345) % 2147483648) / 2147483648);
  const zufall = (keys) => Object.fromEntries(keys.map((k) => [k, Math.round(wuerfel() * 100) / 10]));
  for (let i = 0; i < 2000; i++) {
    const v = zufall(["story", "charaktere", "unterhaltung", "emotion", "inszenierung", "schauspiel", "sound"]);
    for (const cat of AV) assert.equal(app.computeCriteriaScore(v, cat), r2(avErwartet(v)), cat + JSON.stringify(v));
    const g = zufall(["gameplay", "story", "charaktere", "welt", "grafik", "sound", "wiederspielwert"]);
    assert.equal(app.computeCriteriaScore(g, "game"), r2(gameErwartet(g)), JSON.stringify(g));
    const k = zufall(["story", "charaktere", "unterhaltung", "emotion", "inszenierung", "sound"]);
    assert.equal(app.computeCriteriaScore(k, "kids"), r2(kidsErwartet(k)), JSON.stringify(k));
  }
});

test("Entfallene Felder zaehlen nicht mehr mit — egal welcher Wert", () => {
  for (const x of [0, 5, 10]) {
    assert.equal(app.computeCriteriaScore({ ...BESTAND, unterhaltung: x, emotion: x }, "movie"), app.computeCriteriaScore(BESTAND, "movie"));
    assert.equal(app.computeCriteriaScore({ ...GAME_BESTAND, gameplay: x, wiederspielwert: x, sound: x }, "game"), app.computeCriteriaScore(GAME_BESTAND, "game"));
    assert.equal(app.computeCriteriaScore({ ...KIDS_BESTAND, story: x, charaktere: x, inszenierung: x }, "kids"), app.computeCriteriaScore(KIDS_BESTAND, "kids"));
  }
  // Im CSV-Export bleiben alle Spalten erhalten.
  for (const key of ["unterhaltung", "emotion", "gameplay", "wiederspielwert", "sound", "story", "charaktere", "inszenierung"]) {
    assert.ok(app.ALL_CRITERIA_KEYS.includes(key), key);
  }
});

test("Endnote = 75 % Kriterien-Note + 25 % Bauchgefuehl — unveraendert", () => {
  for (const [cat, v] of [["movie", BESTAND], ["game", GAME_BESTAND], ["kids", KIDS_BESTAND]]) {
    const kn = app.computeCriteriaScore(v, cat);
    assert.equal(app.computeFinalScore(v, 8, cat), r2(0.75 * kn + 0.25 * 8), cat);
  }
});

test("Stichprobe je Kategorie: alte (4 Kriterien) gegen neue Note, nichts ueberschrieben", () => {
  const faelle = [
    // [Kategorie, Werte, Bauchgefuehl, Kriteriennote neu, Endnote neu]
    ["movie", BESTAND, 8, 8.11, 8.08],
    ["anime", BESTAND, 8, 8.11, 8.08],
    ["kids", KIDS_BESTAND, 9, 8.75, 8.81],
    ["game", GAME_BESTAND, 8, 7.56, 7.67],
  ];
  for (const [cat, v, p, kn, end] of faelle) {
    assert.equal(app.computeCriteriaScore(v, cat), kn, cat);
    const e = { id: "x", title: "Beispiel", values: { ...v }, personal: p, seasons: [], elo: app.ELO_START, duels: 0 };
    assert.equal(app.entryScore(e, cat), end, cat);
    assert.deepEqual(e.values, v, cat + ": nichts ueberschrieben");
  }
});

test("Gleichmaessige Bewertung: Note gleich dem einheitlichen Wert", () => {
  for (const cat of [...AV, "kids", "game"]) {
    const v = {};
    for (const key of [...app.speicherFelder(cat), ...app.entfalleneFelder(cat)]) v[key] = 8.3;
    assert.equal(app.computeCriteriaScore(v, cat), 8.3, cat);
  }
});

test("Staffeln: jede Staffel wird aus ihren gespeicherten Werten neu verrechnet", () => {
  const s2 = { story: 6, charaktere: 8, unterhaltung: 7, emotion: 9, inszenierung: 5, schauspiel: 6.5, sound: 7 };
  const eintrag = { id: "s", title: "Serie", values: {}, personal: null, elo: app.ELO_START, duels: 0, seasons: [
    { seasonNumber: 1, values: BESTAND, personal: 8, weight: 1 },
    { seasonNumber: 2, values: s2, personal: 7, weight: 1 },
  ] };
  const n = (v, p) => r2(0.75 * r2(avErwartet(v)) + 0.25 * p);
  for (const cat of ["series", "anime", "adultanim"]) {
    assert.equal(app.entryScore(eintrag, cat), r2((n(BESTAND, 8) + n(s2, 7)) / 2), cat);
  }
  const k2 = { story: 8, charaktere: 7, unterhaltung: 9, emotion: 6, inszenierung: 10, sound: 5 };
  const kind = { ...eintrag, seasons: [
    { seasonNumber: 1, values: KIDS_BESTAND, personal: 9, weight: 1 },
    { seasonNumber: 2, values: k2, personal: 6, weight: 1 },
  ] };
  const nk = (v, p) => r2(0.75 * r2(kidsErwartet(v)) + 0.25 * p);
  assert.equal(app.entryScore(kind, "kids"), r2((nk(KIDS_BESTAND, 9) + nk(k2, 6)) / 2));
});

test("Schieber und Konsistenz: neue Bewertung belegt alle Felder", () => {
  /* Film: Story & Charaktere 8, Schauspiel & Inszenierung 6 ->
     story/charaktere 8, schauspiel/inszenierung/sound 6, unterhaltung/emotion 7. */
  let v = app.emptyValues("movie");
  const [sc, si] = app.criteriaFor("movie");
  v = app.kriteriumSetzen(v, sc, 8);
  v = app.kriteriumSetzen(v, si, 6);
  assert.equal(app.isValuesComplete(v, "movie"), true);
  const film = app.mitKonsistenzFeldern("movie", v);
  assert.deepEqual(film, { story: 8, charaktere: 8, schauspiel: 6, inszenierung: 6, sound: 6, unterhaltung: 7, emotion: 7 });
  assert.equal(app.computeCriteriaScore(film, "movie"), r2(8 * 0.6 + 6 * 0.4));

  // Spiel: 9 und 6 -> gameplay/wiederspielwert/sound 7,5.
  let g = app.emptyValues("game");
  app.criteriaFor("game").forEach((c, i) => { g = app.kriteriumSetzen(g, c, [9, 6][i]); });
  assert.deepEqual(app.mitKonsistenzFeldern("game", g), { story: 9, charaktere: 9, welt: 6, grafik: 6, gameplay: 7.5, wiederspielwert: 7.5, sound: 7.5 });

  // Kinderserie: 9, 7, 8 -> story/charaktere/inszenierung 8.
  let k = app.emptyValues("kids");
  app.criteriaFor("kids").forEach((c, i) => { k = app.kriteriumSetzen(k, c, [9, 7, 8][i]); });
  assert.deepEqual(app.mitKonsistenzFeldern("kids", k), { emotion: 9, unterhaltung: 7, sound: 8, story: 8, charaktere: 8, inszenierung: 8 });
  // Krummer Mittelwert: auf das Hundertstel.
  let k2 = app.emptyValues("kids");
  app.criteriaFor("kids").forEach((c, i) => { k2 = app.kriteriumSetzen(k2, c, [9, 7, 7.1][i]); });
  assert.equal(app.mitKonsistenzFeldern("kids", k2).story, 7.7);
});

test("Konsistenz ueberschreibt keine gespeicherten Werte", () => {
  assert.deepEqual(app.mitKonsistenzFeldern("movie", BESTAND), BESTAND);
  assert.deepEqual(app.mitKonsistenzFeldern("kids", KIDS_BESTAND), KIDS_BESTAND);
  assert.deepEqual(app.mitKonsistenzFeldern("game", GAME_BESTAND), GAME_BESTAND);
  // Dokus/Comedy haben keine entfallenen Felder.
  assert.deepEqual(app.mitKonsistenzFeldern("doku", { story: 1 }), { story: 1 });
});

test("Alte Bewertung bearbeiten: unberuehrte Kriterien behalten ihre Einzelwerte", () => {
  const neu = app.kriteriumSetzen(BESTAND, app.criteriaFor("movie")[0], 8);
  assert.equal(neu.story, 8);
  assert.equal(neu.charaktere, 8);
  for (const key of ["unterhaltung", "emotion", "inszenierung", "schauspiel", "sound"]) assert.equal(neu[key], BESTAND[key], key);
});

test("Schnell-Bewertung: einheitlicher Wert, Endnote exakt — in allen acht Kategorien", () => {
  for (const cat of [...AV, "kids", "game", "doku", "comedy"]) {
    const { values, personal } = app.schnellBewertungWerte(cat, 3.5, app.emptyValues(cat));
    const gespeichert = app.mitKonsistenzFeldern(cat, values);
    for (const key of [...app.speicherFelder(cat), ...app.entfalleneFelder(cat)]) assert.equal(gespeichert[key], 7, cat + " " + key);
    assert.equal(personal, 7);
    assert.equal(app.computeFinalScore(gespeichert, personal, cat), 7, cat);
  }
});

test("Dokus und Comedy: zwei Kriterien nach den vorgegebenen Formeln", () => {
  const doku = app.criteriaFor("doku");
  assert.deepEqual(doku.map((c) => [c.label, c.weight]), [["Inhalt & Erzählweise", 0.55], ["Darstellung & Wirkung", 0.45]]);
  const comedy = app.criteriaFor("comedy");
  assert.deepEqual(comedy.map((c) => [c.label, c.weight]), [["Humor & Wiederschauwert", 0.55], ["Charaktere & Umsetzung", 0.45]]);

  // Doku: inhalt = (info*25 + glaubw*10 + aufbau*20)/55, darstellung = (prot*15 + insz*15 + unt*10 + sound*5)/45
  const d = { emotion: 9, schauspiel: 6, story: 8, charaktere: 7, inszenierung: 8, unterhaltung: 5, sound: 4 };
  const inhalt = (9 * 25 + 6 * 10 + 8 * 20) / 55;
  const darst = (7 * 15 + 8 * 15 + 5 * 10 + 4 * 5) / 45;
  assert.equal(app.computeCriteriaScore(d, "doku"), Math.round((inhalt * 0.55 + darst * 0.45) * 100) / 100);
  assert.deepEqual(app.entfalleneFelder("doku"), []);

  // Comedy: Story und Musik zaehlen nicht mehr.
  assert.deepEqual(app.entfalleneFelder("comedy"), ["story", "sound"]);
  const c = { unterhaltung: 9, inszenierung: 8, emotion: 7, charaktere: 6, schauspiel: 9, story: 1, sound: 1 };
  const humor = (9 * 25 + 8 * 15 + 7 * 15) / 55;
  const chars = (6 * 20 + 9 * 10) / 30;
  assert.equal(app.computeCriteriaScore(c, "comedy"), Math.round((humor * 0.55 + chars * 0.45) * 100) / 100);
  assert.equal(app.computeCriteriaScore({ ...c, story: 10, sound: 10 }, "comedy"), app.computeCriteriaScore(c, "comedy"));
});

test("Kontrollwert Rush Hour: ungerundet 9,69375 — die App zeigt 9,70 (ohne Duell-Zuschlag)", () => {
  // Vorausfuellung beim Verschieben: Humor-Gruppe = alter Wert unterhaltung,
  // charaktere/schauspiel bleiben -> (9*20 + 9,5*10)/30.
  const v = { unterhaltung: 10, inszenierung: 10, emotion: 10, charaktere: 9, schauspiel: 9.5 };
  const ungerundet = 0.75 * (10 * 0.55 + ((9 * 20 + 9.5 * 10) / 30) * 0.45) + 0.25 * 9.9;
  assert.ok(Math.abs(ungerundet - 9.69375) < 1e-9);
  // Die App rundet die Kriteriennote wie bei jeder Bewertung zuerst auf
  // zwei Stellen (9,625 -> 9,63); daraus 0,75 * 9,63 + 0,25 * 9,9 = 9,6975.
  assert.equal(app.computeCriteriaScore(app.mitKonsistenzFeldern("comedy", v), "comedy"), 9.63);
  assert.equal(app.computeFinalScore(app.mitKonsistenzFeldern("comedy", v), 9.9, "comedy"), 9.7);
});

test("Bewertungsformular: 2 bzw. 3 Kriterien-Schieber plus Bauchgefuehl", () => {
  const anzahl = { movie: 2, series: 2, anime: 2, adultanim: 2, game: 2, kids: 3 };
  const weg = {
    movie: ["Unterhaltung", "Emotion", "Soundtrack"], anime: ["Unterhaltung & Wirkung"],
    game: ["Gameplay", "Wiederspielwert"], kids: ["Story & Charaktere", "Animation & Optik"],
  };
  for (const [cat, n] of Object.entries(anzahl)) {
    const html = renderToStaticMarkup(createElement(app.RatingForm, {
      category: cat, categoryLabel: "X", initialTitle: "T", onSave() {}, onCancel() {},
    }));
    assert.equal((html.match(/type="range"/g) || []).length, n + 1, cat);
    const t = text(html);
    for (const c of app.criteriaFor(cat)) assert.ok(t.includes(c.label), cat + ": " + c.label);
    for (const alt of weg[cat] || []) assert.ok(!t.includes(alt), cat + ": " + alt + " steht noch da");
  }
});

test("Formular mit alter Bewertung zeigt die verrechneten Werte", () => {
  const html = text(renderToStaticMarkup(createElement(app.RatingForm, {
    category: "movie", categoryLabel: "Film", initialTitle: "T",
    initialValues: BESTAND, initialPersonal: 8, onSave() {}, onCancel() {},
  })));
  // (9*25 + 7*20)/45 = 8,11 -> "8.1"; (8*10 + 7,5*10 + 9,5*5)/25 = 8,10 -> "8.1"
  assert.ok(/Story & Charaktere 60% 8\.1/.test(html), html.slice(0, 400));
  assert.ok(/Schauspiel & Inszenierung 40% 8\.1/.test(html));
});

test("Detailansicht: nur die neuen Kriterien mit Gewicht und Wert, plus Bauchgefuehl", () => {
  const faelle = [
    ["anime", BESTAND, 8, [["Story & Charaktere", "60%", "8.1"], ["Synchronstimme & Animation", "40%", "8.1"]], ["Unterhaltung", "Soundtrack"]],
    ["game", GAME_BESTAND, 8, [["Story & Charaktere", "70%", "7.4"], ["Welt & Grafik", "30%", "8.0"]], ["Gameplay", "Wiederspielwert"]],
    ["kids", KIDS_BESTAND, 9, [["Nostalgie / Wiedersehenswert", "40%", "9.5"], ["Unterhaltung & Humor", "30%", "7.5"], ["Intro & Musik", "30%", "9.0"]], ["Story & Charaktere", "Animation & Optik"]],
  ];
  for (const [cat, v, p, erwartet, weg] of faelle) {
    const eintrag = { id: "x", category: cat, title: "Beispiel", poster: "", values: { ...v }, personal: p, seasons: [], elo: app.ELO_START, duels: 0, siege: 0, watchCount: 1 };
    const t = text(renderToStaticMarkup(createElement(app.DetailView, {
      entry: eintrag, category: cat, singular: "X", busy: false,
      onBack() {}, onEdit() {}, onDelete() {}, onSaveAngaben() {},
      onSaveWatchCount() {}, onAmSchauen() {}, onEloZuruecksetzen() {}, onVerrechnen() {},
    })));
    for (const [label, gewicht, wert] of erwartet) {
      assert.ok(t.includes(label + " ") && new RegExp(gewicht + " " + wert.replace(".", "\\.")).test(t.slice(t.indexOf(label))), cat + ": " + label + " " + t.slice(t.indexOf(label), t.indexOf(label) + 120));
    }
    assert.ok(t.includes("Bauchgefühl"), cat + ": Bauchgefuehl");
    for (const alt of weg) assert.ok(!t.includes(alt), cat + ": " + alt + " steht noch da");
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
