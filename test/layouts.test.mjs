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
  "topDerKategorie", "amSchauenUeberAlle", "RegaleStart", "CATEGORIES", "accentFor",
  "begruessung", "bentoAnordnen", "BentoStart",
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

/* ---------------- Regale ---------------- */

const kat = (key) => app.CATEGORIES.find((c) => c.key === key);
const bewertet = (id, title, score, extra = {}) => ({ id, title, poster: "", score, ...extra });

test("Top 10 einer Kategorie: Reihenfolge der Rangliste, hoechstens zehn", () => {
  const liste = Array.from({ length: 14 }, (_, i) => bewertet("x" + i, "T" + i, 5 + i / 10));
  const top = app.topDerKategorie(liste, false);
  assert.equal(top.length, 10);
  assert.equal(top[0].id, "x13");
  assert.equal(top[9].id, "x4");
});

test("Am Schauen ueber alle sichtbaren Kategorien, zuletzt bearbeitet zuerst", () => {
  const amSchauen = {
    movie: [{ id: "f", title: "Film", updatedAt: 10 }],
    series: [{ id: "s", title: "Serie", updatedAt: 30 }],
    anime: [{ id: "a", title: "Anime", updatedAt: 20 }],
  };
  const sichtbar = [kat("movie"), kat("series")]; // Anime ausgeblendet
  const reihe = app.amSchauenUeberAlle(sichtbar, amSchauen).map((x) => x.eintrag.id);
  assert.deepEqual(reihe, ["s", "f"]);
});

function regale(props) {
  return html(app.RegaleStart, {
    geladen: true, sterne: false, kopfbild: "", onDetail() {}, onAlle() {}, onAmSchauen() {},
    ...props,
  });
}

test("Regale: ein Regal je sichtbarer Kategorie mit Eintraegen, in deren Reihenfolge", () => {
  const h = regale({
    kategorien: [kat("series"), kat("movie"), kat("anime")],
    ranked: { movie: [bewertet("m", "Alien", 8)], series: [bewertet("s", "Dark", 9)], anime: [] },
    amSchauen: {},
  });
  const titel = [...h.matchAll(/<section[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(titel, [kat("series").label, kat("movie").label]);
  assert.equal((h.match(/Alle ›/g) || []).length, 2);
  assert.ok(h.includes("color:" + app.accentFor("series")));
});

test("Regale: laeuft nichts, steht das Kopfbild mit \"Gerade läuft nichts\"", () => {
  const h = regale({
    kategorien: [kat("movie")], ranked: { movie: [bewertet("m", "Alien", 8)] }, amSchauen: {},
    kopfbild: "https://example.org/kopf.jpg",
  });
  assert.match(h, /Gerade läuft nichts/);
  assert.match(h, /src="https:\/\/example\.org\/kopf\.jpg"/);
});

test("Regale: Banner mit Titel, Staffel/Folge und Fortschritt; mehrere nebeneinander", () => {
  const office = { id: "o", title: "The Office", updatedAt: 5, episodesPerSeason: [6, 22], staffelNr: 2, folgeNr: 7, imdbId: "tt0386676", backdrop: "https://example.org/o.jpg" };
  const dark = { id: "d", title: "Dark", updatedAt: 3, episodesPerSeason: [10], staffelNr: 1, folgeNr: 2 };
  const h = regale({ kategorien: [kat("series")], ranked: { series: [] }, amSchauen: { series: [office, dark] } });
  assert.match(h, /The Office/);
  assert.match(h, /S2 · 7\/22/);
  assert.match(h, /role="progressbar"/);
  assert.match(h, /src="https:\/\/example\.org\/o\.jpg"/);
  assert.match(h, /Stremio/);
  assert.ok(h.indexOf("The Office") < h.indexOf("Dark"));
  assert.ok(!/Gerade läuft nichts/.test(h));
});

test("Regale: leere Sammlung — Hinweis statt leerer Regale", () => {
  const h = regale({ kategorien: [kat("movie")], ranked: { movie: [] }, amSchauen: {} });
  assert.match(h, /Noch nichts bewertet/);
  assert.ok(!/<section/.test(h));
});

/* ---------------- Bento-Start ---------------- */

test("Begruessung nach Tageszeit, ohne Namen", () => {
  const um = (h) => app.begruessung(new Date(2027, 0, 1, h, 0));
  assert.equal(um(8), "Guten Morgen");
  assert.equal(um(13), "Guten Tag");
  assert.equal(um(19), "Guten Abend");
  assert.equal(um(23), "Gute Nacht");
  assert.equal(um(3), "Gute Nacht");
});

test("Kacheln lueckenlos: jede Reihe ist voll", () => {
  const voll = (kacheln, spalten) => {
    let frei = spalten;
    for (const k of app.bentoAnordnen(kacheln, spalten)) {
      assert.ok(k.spalten <= frei, "Kachel passt nicht in die Reihe");
      frei -= k.spalten;
      if (frei === 0) frei = spalten;
    }
    assert.equal(frei, spalten, "letzte Reihe nicht voll");
  };
  const S = { breit: false }, B = { breit: true };
  for (const spalten of [2, 4]) {
    voll([B, S, S, S, S, B, B], spalten);
    voll([B, S, S, S, B, B], spalten); // eine Platz-1-Kachel fehlt
    voll([S, B], spalten);
    voll([B], spalten);
    voll([S, S, S, B, S, B], spalten);
  }
});

const bento = (props) => html(app.BentoStart, {
  geladen: true, sterne: false, xp: 170, spalten: 2, jetzt: new Date(2027, 0, 1, 19, 0),
  watchlist: {}, amSchauen: {},
  onAmSchauen() {}, onKategorie() {}, onStatistik() {}, onRang() {}, onWasSchauIch() {},
  ...props,
});

test("Bento: alle Kacheln mit Daten", () => {
  const h = bento({
    kategorien: [kat("movie"), kat("series"), kat("anime")],
    ranked: {
      movie: [bewertet("m", "Alien", 8.1, { runtimeMinutes: 117 }), bewertet("n", "Tenet", 6.2, { runtimeMinutes: 150 })],
      series: [bewertet("s", "Dark", 9.6)],
      anime: [bewertet("a", "Frieren", 9.9)],
    },
    amSchauen: { series: [{ id: "d", title: "Dark", episodesPerSeason: [10], staffelNr: 1, folgeNr: 4, updatedAt: 1 }] },
    watchlist: { movie: [{ id: "w", title: "Dune" }] },
  });
  assert.match(h, /Guten Abend/);
  for (const t of ["Am Schauen", "Platz 1 · " + kat("movie").label, "Platz 1 · " + kat("series").label, "Bewertet", "Sehzeit", "Dein Rang", "Was schau ich?"]) {
    assert.ok(h.includes(t), t);
  }
  // Nur die ersten beiden Kategorien mit Eintraegen bekommen "Platz 1".
  assert.ok(!h.includes("Platz 1 · " + kat("anime").label));
  assert.match(h, />8\.10</);
  assert.match(h, />4<\/div>/); // Bewertet: 4 Titel
  assert.match(h, /S1 · 4\/10/);
});

test("Bento: ohne Daten entfallen die Kacheln, der Rang bleibt", () => {
  const h = bento({ kategorien: [kat("movie")], ranked: { movie: [] } });
  assert.ok(!/Platz 1/.test(h));
  assert.ok(!/Sehzeit/.test(h));
  assert.ok(!/Was schau ich\?/.test(h));
  assert.ok(!/>Bewertet</.test(h));
  assert.match(h, /Dein Rang/);
  assert.match(h, /grid-column:span 2/);
});

test("Bento: Sternemodus zeigt Platz 1 als Sterne", () => {
  const h = bento({ sterne: true, kategorien: [kat("movie")], ranked: { movie: [bewertet("m", "Alien", 8.1)] } });
  assert.match(h, />4★</);
});
