/**
 * Tests fuer die Bewertungsanzeige "Sterne statt Zahlen-Note".
 *
 * Wie in den uebrigen Tests wird src/App.jsx im Original geprueft:
 * uebersetzt, um eine Ausfuhrliste ergaenzt, geladen; Bausteine werden
 * mit renderToStaticMarkup wirklich gerendert — einmal ohne und einmal
 * mit eingeschalteter Sterne-Anzeige (ueber den Kontext).
 *
 * Die Zusagen:
 *
 *   1. Sterne = Endnote / 2, kaufmaennisch auf halbe Sterne gerundet;
 *      gerechnet mit der angezeigten, auf 0–10 begrenzten Note.
 *   2. Ein halber Stern ist ein Umriss plus ein auf 50 % Breite
 *      beschnittener gefuellter Stern.
 *   3. Ohne Einstellung bleibt alles bei der Zahlen-Note.
 *   4. Eingeschaltet: Ranglisten-Zeile, Top 10 und Detailansicht zeigen
 *      Sterne; die Detailansicht nennt darunter die genaue Note.
 *   5. Unbewertet bleibt die graue Pille mit "–".
 *   6. Die Einstellung steht im Daten-Panel, wird gemerkt und aendert
 *      keine Note.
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
  "sterneAusNote",
  "sterneText",
  "Sterne",
  "SterneNote",
  "ScoreBadge",
  "SterneAnzeigeContext",
  "ladeSterneAnzeige",
  "speichereSterneAnzeige",
  "STERNE_ANZEIGE_SCHLUESSEL",
  "BewertungsanzeigeEinstellung",
  "einstellungBewertungsanzeigeText",
  "RanglistenZeile",
  "DetailView",
  "entryScore",
  "ELO_START",
  "STERN_GROESSE",
  "STERN_GROESSE_GROSS",
  "RatingForm",
  "schnellBewertungWerte",
  "schnellBewertungMoeglich",
  "computeCriteriaScore",
  "computeFinalScore",
  "kriteriumWert",
  "criteriaFor",
];

const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");

async function ladeLogik() {
  const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-sterne-"));
  const datei = join(verzeichnis, "sterne.mjs");
  const projekt = new URL("../node_modules/", import.meta.url).href;
  const mitPfaden = code.replace(
    /from\s+"(react[^"]*)"/g,
    (_, name) => 'from "' + projekt + name + '/index.js"'
  );
  await writeFile(datei, mitPfaden + "\nexport { " + GEPRUEFT.join(", ") + " };\n");
  return await import(pathToFileURL(datei).href);
}

const app = await ladeLogik();

function mitSternen(element) {
  return renderToStaticMarkup(createElement(app.SterneAnzeigeContext.Provider, { value: true }, element));
}

function text(markup) {
  return markup.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

/* Die Fuellbreiten der fuenf Sterne, wie sie im Markup stehen. */
function fuellungen(markup) {
  const sterne = markup.split('aria-hidden="true" style="position:relative').slice(1);
  return sterne.map((teil) => {
    const m = teil.match(/class="stern-fuellung"[^>]*width:([0-9.]+)%/);
    return m ? Number(m[1]) : 0;
  });
}

const BESTAND = { story: 9, charaktere: 7, unterhaltung: 8.5, emotion: 6, inszenierung: 7.5, schauspiel: 8, sound: 9.5 };

function eintrag(extra = {}) {
  return {
    id: "x", category: "movie", title: "Beispiel", poster: "", values: { ...BESTAND },
    personal: 8, seasons: [], elo: app.ELO_START, duels: 0, siege: 0, watchCount: 1, ...extra,
  };
}

/* ---------------------------------------------------------------- */

test("Sterne = Endnote / 2, kaufmaennisch auf 0,5 gerundet", () => {
  const faelle = [
    [10, 5], [9.53, 5], [9.49, 4.5], [9.5, 5], [8.5, 4.5], [8.49, 4],
    [7.94, 4], [7.5, 4], [7.49, 3.5], [5, 2.5], [1.2, 0.5], [0.49, 0], [0, 0],
  ];
  for (const [note, sterne] of faelle) assert.equal(app.sterneAusNote(note), sterne, String(note));
  // Begrenzt wie die angezeigte Note: ein Zuschlag ueber 10 bleibt bei 5.
  assert.equal(app.sterneAusNote(10.3), 5);
  assert.equal(app.sterneAusNote(null), null);
  assert.equal(app.sterneText(4.5), "4,5");
});

test("Volle, halbe und leere Sterne ueber die Breite der Fuellung", () => {
  assert.deepEqual(fuellungen(renderToStaticMarkup(createElement(app.Sterne, { anzahl: 3.5 }))), [100, 100, 100, 50, 0]);
  assert.deepEqual(fuellungen(renderToStaticMarkup(createElement(app.Sterne, { anzahl: 5 }))), [100, 100, 100, 100, 100]);
  assert.deepEqual(fuellungen(renderToStaticMarkup(createElement(app.Sterne, { anzahl: 0 }))), [0, 0, 0, 0, 0]);
  // Jeder Stern hat seinen Umriss — auch die leeren.
  const html = renderToStaticMarkup(createElement(app.Sterne, { anzahl: 0.5 }));
  assert.equal((html.match(/fill="none"/g) || []).length, 5);
  assert.deepEqual(fuellungen(html), [50, 0, 0, 0, 0]);
});

test("Ohne Einstellung bleibt die Zahlen-Note", () => {
  const html = renderToStaticMarkup(createElement(app.ScoreBadge, { score: 9.53 }));
  assert.equal(text(html), "9.53");
  assert.ok(!html.includes("stern-fuellung"));
});

test("Mit Einstellung: Sterne statt Pille, die Zahl steckt im Titel", () => {
  const html = mitSternen(createElement(app.ScoreBadge, { score: 9.53 }));
  assert.ok(html.includes("sterne-note"));
  assert.ok(html.includes('aria-label="5 von 5 Sternen (Endnote 9.53)"'), html);
  assert.equal(text(html), "", "in der Liste steht keine sichtbare Zahl");
  const halb = mitSternen(createElement(app.ScoreBadge, { score: 7.5 }));
  assert.deepEqual(fuellungen(halb), [100, 100, 100, 100, 0]);
  const dreiEinhalb = mitSternen(createElement(app.ScoreBadge, { score: 7.0 }));
  assert.deepEqual(fuellungen(dreiEinhalb), [100, 100, 100, 50, 0]);
});

test("Unbewertet bleibt die graue Pille mit Strich", () => {
  const html = mitSternen(createElement(app.ScoreBadge, { score: null }));
  assert.equal(text(html), "–");
  assert.ok(!html.includes("sterne-note"));
});

test("Ranglisten-Zeile (auch Top 10): Sterne statt Pille", () => {
  const e = { ...eintrag(), score: 7.94 };
  const ohne = renderToStaticMarkup(createElement(app.RanglistenZeile, { platz: 1, eintrag: e }));
  assert.ok(text(ohne).includes("7.94"));
  const mit = mitSternen(createElement(app.RanglistenZeile, { platz: 1, eintrag: e }));
  assert.ok(!text(mit).includes("7.94"));
  assert.deepEqual(fuellungen(mit), [100, 100, 100, 100, 0]);
});

test("Detailansicht: grosse Sterne, darunter die genaue Note", () => {
  const e = eintrag();
  e.score = app.entryScore(e, "movie");
  const requisiten = {
    entry: e, category: "movie", singular: "Film", busy: false,
    onBack() {}, onEdit() {}, onDelete() {}, onSaveAngaben() {},
    onSaveWatchCount() {}, onAmSchauen() {}, onEloZuruecksetzen() {}, onVerrechnen() {},
  };
  const mit = mitSternen(createElement(app.DetailView, requisiten));
  assert.ok(text(mit).includes(e.score.toFixed(2) + " / 10"), text(mit).slice(0, 300));
  assert.ok(mit.includes('width="' + app.STERN_GROESSE_GROSS + '"'), "grosse Sterne");
  const ohne = renderToStaticMarkup(createElement(app.DetailView, requisiten));
  assert.ok(!text(ohne).includes(" / 10"));
});

test("Der Schalter im Daten-Panel", () => {
  const aus = renderToStaticMarkup(createElement(app.BewertungsanzeigeEinstellung, { an: false, onAendern() {} }));
  assert.ok(aus.includes('role="switch"') && aus.includes('aria-checked="false"'));
  assert.ok(text(aus).includes("Sterne statt Zahlen-Note"));
  const an = renderToStaticMarkup(createElement(app.BewertungsanzeigeEinstellung, { an: true, onAendern() {} }));
  assert.ok(an.includes('aria-checked="true"'));
  assert.equal(app.einstellungBewertungsanzeigeText(true), "Sterne");
  assert.equal(app.einstellungBewertungsanzeigeText(false), "Zahlen-Note");
  // Der Abschnitt steht im Panel und haengt am App-Zustand.
  assert.match(QUELLE, /<StatsAbschnitt\s+titel="Bewertungsanzeige"/);
  assert.match(QUELLE, /<SterneAnzeigeContext\.Provider value=\{sterneAnzeige\}>/);
});

test("Die Einstellung wird gemerkt; Vorgabe ist aus", () => {
  const speicher = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (speicher.has(k) ? speicher.get(k) : null),
      setItem: (k, v) => speicher.set(k, String(v)),
    },
  };
  try {
    assert.equal(app.ladeSterneAnzeige(), false);
    app.speichereSterneAnzeige(true);
    assert.equal(speicher.get(app.STERNE_ANZEIGE_SCHLUESSEL), "1");
    assert.equal(app.ladeSterneAnzeige(), true);
    app.speichereSterneAnzeige(false);
    assert.equal(app.ladeSterneAnzeige(), false);
  } finally {
    delete globalThis.window;
  }
  // Ohne localStorage: still die Vorgabe.
  assert.equal(app.ladeSterneAnzeige(), false);
});

test("Die Anzeige aendert keine Note", () => {
  const e = eintrag();
  const vorher = app.entryScore(e, "movie");
  mitSternen(createElement(app.ScoreBadge, { score: vorher }));
  assert.equal(app.entryScore(e, "movie"), vorher);
  assert.deepEqual(e.values, BESTAND);
});

/* ---------------------------------------------------------------- *
 * Groessere Sterne und Schnell-Bewertung
 * ---------------------------------------------------------------- */

test("Sterne sind groesser: Liste 18 px, Detailansicht 30 px", () => {
  assert.equal(app.STERN_GROESSE, 18);
  assert.equal(app.STERN_GROESSE_GROSS, 30);
  assert.ok(mitSternen(createElement(app.ScoreBadge, { score: 8 })).includes('width="18"'));
  assert.ok(mitSternen(createElement(app.ScoreBadge, { score: 8, size: "lg" })).includes('width="30"'));
});

test("Schnell-Bewertung: Sterne x 2 in alle Kriterien und ins Bauchgefuehl — Endnote exakt", () => {
  for (const cat of ["movie", "series", "anime", "adultanim"]) {
    for (let st = 0; st <= 5; st += 0.5) {
      const { values, personal } = app.schnellBewertungWerte(cat, st, {});
      assert.equal(personal, st * 2);
      for (const c of app.criteriaFor(cat)) assert.equal(app.kriteriumWert(values, c), st * 2, cat + " " + c.label);
      assert.equal(Object.keys(values).length, 5, "die fuenf Felder der zwei Kriterien");
      assert.equal(app.computeFinalScore(values, personal, cat), st * 2, cat + " " + st);
      const e = { id: "q", title: "Q", values, personal, seasons: [], elo: app.ELO_START, duels: 0 };
      assert.equal(app.entryScore(e, cat), st * 2);
    }
  }
});

test("Schnell-Bewertung: andere Felder in values bleiben unberuehrt", () => {
  const { values } = app.schnellBewertungWerte("movie", 3.5, { story: 2, fremd: 4 });
  assert.equal(values.story, 7);
  assert.equal(values.fremd, 4);
});

test("Schnell-Bewertung nur bei Film/Serie/Anime/Adult Animation", () => {
  for (const cat of ["movie", "series", "anime", "adultanim"]) assert.equal(app.schnellBewertungMoeglich(cat), true, cat);
  for (const cat of ["kids", "doku", "comedy", "game"]) assert.equal(app.schnellBewertungMoeglich(cat), false, cat);
});

function formular(cat, extra = {}) {
  return createElement(app.RatingForm, {
    category: cat, categoryLabel: "X", initialTitle: "T", onSave() {}, onCancel() {}, ...extra,
  });
}

test("Reiter Ausfuehrlich/Schnell nur mit eingeschalteter Sterne-Anzeige; Vorgabe Ausfuehrlich", () => {
  const ohne = renderToStaticMarkup(formular("movie"));
  assert.ok(!ohne.includes("Schnell (Sterne)"), "ohne Sterne-Anzeige kein Reiter");
  const mit = mitSternen(formular("movie"));
  assert.ok(mit.includes("Schnell (Sterne)") && mit.includes("Ausführlich"));
  assert.match(mit, /aria-selected="true"[^>]*>Ausführlich/);
  assert.equal((mit.match(/type="range"/g) || []).length, 3, "Vorgabe: die Schieber der ausfuehrlichen Bewertung");
  // Nicht bei Kinderserien/Spielen, nicht mit Staffeln.
  assert.ok(!mitSternen(formular("kids")).includes("Schnell (Sterne)"));
  assert.ok(!mitSternen(formular("game")).includes("Schnell (Sterne)"));
  const staffel = { seasonNumber: 1, values: app.schnellBewertungWerte("series", 4, {}).values, personal: 8, weight: 1 };
  assert.ok(!mitSternen(formular("series", { initialSeasons: [staffel] })).includes("Schnell (Sterne)"));
});
