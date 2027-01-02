/**
 * Tests fuer die Layouts: Klassisch und Regale (mit Poster-Ansicht).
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
  "APP_NAME_ZEILEN", "LAYOUTS", "layoutLesen", "layoutMitStart", "einstellungLayoutText", "navigationAktiv",
  "LayoutEinstellung", "UntereLeiste", "KopfNavigation", "KompaktKopf", "APP_NAME", "AmSchauenZeile",
  "PosterNote", "RasterKachel", "PosterRaster", "SterneAnzeigeContext", "MEDAILLEN",
  "topDerKategorie", "amSchauenUeberAlle", "RegaleStart", "CATEGORIES", "accentFor",
  "layoutMigrieren", "bibliothekAnsichtLesen", "ladeLayout", "ladeBibliothekAnsicht",
  "LAYOUT_SCHLUESSEL", "BIBLIOTHEK_ANSICHT_SCHLUESSEL", "AnsichtUmschalter",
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

test("Zwei Layouts, Klassisch ist die Vorgabe; Unbekanntes faellt auf Klassisch", () => {
  assert.deepEqual(app.LAYOUTS.map((l) => l.key), ["klassisch", "regale"]);
  assert.equal(app.layoutLesen(null), "klassisch");
  assert.equal(app.layoutLesen("quatsch"), "klassisch");
  assert.equal(app.einstellungLayoutText("regale"), "Regale");
});

test("Alte Werte: Bento-Start wird Regale, Poster-Wand wird Regale mit Poster-Ansicht", () => {
  assert.deepEqual(app.layoutMigrieren("bento"), { layout: "regale", ansicht: null });
  assert.deepEqual(app.layoutMigrieren("poster"), { layout: "regale", ansicht: "poster" });
  assert.deepEqual(app.layoutMigrieren("regale"), { layout: "regale", ansicht: null });
  assert.deepEqual(app.layoutMigrieren("klassisch"), { layout: "klassisch", ansicht: null });
  assert.deepEqual(app.layoutMigrieren(null), { layout: "klassisch", ansicht: null });
  assert.deepEqual(app.layoutMigrieren(""), { layout: "klassisch", ansicht: null });
  // Der Name eines alten Layouts darf nie zu einem leeren Bildschirm fuehren.
  assert.equal(app.einstellungLayoutText("bento"), "Regale");
  assert.equal(app.einstellungLayoutText("poster"), "Regale");
  assert.equal(app.layoutMitStart("bento"), true);
});

/* localStorage fuer die Lade-Funktionen nachbilden. */
function mitSpeicher(werte, fn) {
  const speicher = new Map(Object.entries(werte));
  const vorher = globalThis.window;
  globalThis.window = { localStorage: {
    getItem: (k) => (speicher.has(k) ? speicher.get(k) : null),
    setItem: (k, v) => speicher.set(k, String(v)),
  } };
  try { return fn(speicher); } finally { globalThis.window = vorher; }
}

test("Alter Wert wird beim Laden einmal umgeschrieben", () => {
  mitSpeicher({ [app.LAYOUT_SCHLUESSEL]: "poster" }, (sp) => {
    assert.equal(app.ladeLayout(), "regale");
    assert.equal(sp.get(app.LAYOUT_SCHLUESSEL), "regale");
    assert.equal(sp.get(app.BIBLIOTHEK_ANSICHT_SCHLUESSEL), "poster");
    assert.equal(app.ladeBibliothekAnsicht(), "poster");
  });
  mitSpeicher({ [app.LAYOUT_SCHLUESSEL]: "bento" }, (sp) => {
    assert.equal(app.ladeLayout(), "regale");
    assert.equal(sp.get(app.LAYOUT_SCHLUESSEL), "regale");
    assert.equal(sp.has(app.BIBLIOTHEK_ANSICHT_SCHLUESSEL), false);
    assert.equal(app.ladeBibliothekAnsicht(), "liste");
  });
  // Eine schon gewaehlte Ansicht wird nicht ueberschrieben.
  mitSpeicher({ [app.LAYOUT_SCHLUESSEL]: "poster", [app.BIBLIOTHEK_ANSICHT_SCHLUESSEL]: "liste" }, (sp) => {
    assert.equal(app.ladeLayout(), "regale");
    assert.equal(sp.get(app.BIBLIOTHEK_ANSICHT_SCHLUESSEL), "liste");
  });
  // Nichts gespeichert: nichts wird geschrieben.
  mitSpeicher({}, (sp) => {
    assert.equal(app.ladeLayout(), "klassisch");
    assert.equal(sp.size, 0);
  });
});

test("Bibliothek-Ansicht: Liste ist die Vorgabe, Unbekanntes wird Liste", () => {
  assert.equal(app.bibliothekAnsichtLesen(null), "liste");
  assert.equal(app.bibliothekAnsichtLesen("poster"), "poster");
  assert.equal(app.bibliothekAnsichtLesen("kacheln"), "liste");
});

test("Nur Regale hat Startseite und Leiste", () => {
  assert.deepEqual(app.LAYOUTS.filter((l) => app.layoutMitStart(l.key)).map((l) => l.key), ["regale"]);
});

test("Welcher Punkt der Leiste aktiv ist", () => {
  assert.equal(app.navigationAktiv({ showExport: true, activeTab: "stats" }), "mehr");
  assert.equal(app.navigationAktiv({ showExport: false, activeTab: "start" }), "start");
  assert.equal(app.navigationAktiv({ showExport: false, activeTab: "stats" }), "statistik");
  assert.equal(app.navigationAktiv({ showExport: false, activeTab: "series" }), "bibliothek");
  assert.equal(app.navigationAktiv({ showExport: false, activeTab: "minigames" }), null);
});

test("Die Zeile Layout: zwei Kacheln, die aktive markiert", () => {
  const h = html(app.LayoutEinstellung, { wahl: "regale", onAendern() {} });
  assert.equal((h.match(/aria-pressed=/g) || []).length, 2);
  assert.ok(!/Bento|Poster-Wand/.test(h));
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
  // Der Name steht zweizeilig (APP_NAME_ZEILEN), vollstaendig und ohne Kuerzung.
  for (const zeile of app.APP_NAME_ZEILEN) assert.ok(h.includes(">" + zeile.replace(/'/g, "&#x27;") + "<"), zeile);
  assert.ok(!/text-overflow:ellipsis/.test(h), "nie mit …");
  assert.match(h, /font-size:15px/);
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
  // Kein Personenname fest im Kopf: der Name kommt aus APP_NAME (in Zeilen).
  const kompakt = QUELLE.slice(QUELLE.indexOf("function KompaktKopf"), QUELLE.indexOf("function useTastaturOffen"));
  assert.match(kompakt, /\{APP_NAME_ZEILEN\.map\(\(zeile, i\) => \(/);
});

/* ---------------- Poster-Raster ---------------- */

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

test("Im Quelltext: die Poster-Ansicht ersetzt nur die Liste unter Bewertet, nur in Regale", () => {
  assert.match(QUELLE, /const posterAnsicht = layout === "regale" && bibliothekAnsicht === "poster";/);
  assert.match(QUELLE, /const liste = posterAnsicht \? \(/);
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

/* ---------------- Umschalter Liste/Poster ---------------- */

test("Umschalter: zwei Knoepfe mit aria-label, 40x32, aktiver in der Kategoriefarbe", () => {
  const h = html(app.AnsichtUmschalter, { wert: "poster", onAendern() {} });
  assert.match(h, /role="group"/);
  assert.match(h, /aria-label="Als Liste anzeigen" aria-pressed="false"/);
  assert.match(h, /aria-label="Als Poster anzeigen" aria-pressed="true"/);
  assert.equal((h.match(/width:40px;height:32px/g) || []).length, 2);
  // Die Tippflaeche ragt in den vorhandenen Abstand, die Zeile waechst nicht.
  assert.match(h, /margin:-9px -8px -9px 0/);
  const aktiv = h.slice(h.indexOf('aria-pressed="true"'));
  assert.match(aktiv, /color:var\(--accent/);
});

test("Im Quelltext: Umschalter nur in Regale und nur unter Bewertet", () => {
  assert.match(QUELLE, /const zaehler = layout === "regale" \? \(/);
  assert.match(QUELLE, /<AnsichtUmschalter wert=\{bibliothekAnsicht\} onAendern=\{aendereBibliothekAnsicht\} \/>/);
  // Der Zaehler gehoert zum Zweig "bewertet" — Am Schauen und Watchlist haben ihn nicht.
  const bewertet = QUELLE.indexOf('{mode === "list" && unterReiter === "bewertet" && (() => {');
  const zaehler = QUELLE.indexOf("const zaehler = layout");
  assert.ok(bewertet > 0 && zaehler > bewertet);
  assert.equal((QUELLE.match(/<AnsichtUmschalter /g) || []).length, 1);
});

/* ---------------- Bildkopf in der Bibliothek ---------------- */

test("Im Quelltext: Regale zeigt in der Bibliothek den Bildkopf, auf Start/Statistik versteckt ueber dem kompakten Kopf", () => {
  assert.match(QUELLE, /const bildkopfInBibliothek = mitStart && navAktiv === "bibliothek";/);
  assert.match(QUELLE, /const versteckterKopf = mitStart && \(navAktiv === "start" \|\| navAktiv === "statistik"\);/);
  assert.match(QUELLE, /const mitBildkopf = !mitStart \|\| bildkopfInBibliothek \|\| versteckterKopf;/);
  assert.match(QUELLE, /\{mitBildkopf && \(\s*\/\* Header/);
  assert.match(QUELLE, /\{mitStart && !bildkopfInBibliothek && \(\s*<KompaktKopf/);
  // Im Bildkopf von Regale nur das Minispiele-Symbol (am Desktop davor die Navigation).
  const zweig = QUELLE.slice(QUELLE.indexOf("{mitStart ? ("), QUELLE.indexOf("{mitStart ? (") + 900);
  assert.match(zweig, /title="Minispiele"/);
  assert.ok(!/title="Statistik"/.test(zweig) && !/title="Daten/.test(zweig));
});

test("Versteckter Kopf: schmale Ansicht vor dem ersten Bild, weiches Einrasten, Name nie doppelt", () => {
  // Die Stelle wird in einem Layout-Effekt eingestellt, nicht danach.
  const haken = QUELLE.slice(QUELLE.indexOf("function useVersteckterKopf("), QUELLE.indexOf("POSTER — Bausteine fuer Regale"));
  assert.match(haken, /useLayoutEffect\(\(\) => \{\s*if \(typeof document === "undefined"\) return undefined;\s*document\.documentElement\.classList\.toggle\("kopf-versteckt", aktiv\);/);
  assert.match(haken, /window\.scrollY < hoehe\(\) \* 0\.72/);
  assert.match(QUELLE, /const ersteSchmaleAnsicht = useRef\(false\);\s*useLayoutEffect\(/);
  // Seitenwechsel auf Start/Statistik: feste Stelle statt gemerkter Position.
  assert.match(QUELLE, /versteckterKopf && \(seite === "start" \|\| seite === "stats"\) \? kopfVersteck\.vorbereiten\(\) : null/);
  // Erneutes Antippen in der Leiste: wieder schmal.
  assert.match(QUELLE, /\(ziel === "start" && activeTab === "start"\) \|\| \(ziel === "statistik" && activeTab === "stats"\)\)\) \{\s*kopfVersteck\.schmaleAnsicht\(false\);/);
  assert.match(QUELLE, /html\.kopf-versteckt \{ scroll-snap-type: y proximity; \}/);
  assert.match(QUELLE, /\.kompakt-kopf\.offen \.kompakt-name \{ opacity: 0; pointer-events: none; \}/);
  assert.match(QUELLE, /\.kompakt-kopf\.offen \.kompakt-rang \{ transform: translateX\(calc\(-1 \* var\(--name-platz, 0px\)\)\); \}/);
  // Nur transform und opacity bewegen sich.
  assert.match(QUELLE, /\.kompakt-name, \.kompakt-rang \{ transition: opacity var\(--bewegung-rein\), transform var\(--bewegung-rein\); \}/);
  // Genug Hoehe, damit die Stelle auch bei kurzem Inhalt erreichbar ist.
  assert.match(QUELLE, /minHeight: versteckterKopf \? "calc\(100vh \+ var\(--versteckt-hoehe, 0px\)\)" : "100vh"/);
});

test("Kompakter Kopf: offen blendet den Namen aus, sonst steht er da", () => {
  const props = { xp: 0, geladen: true, onRang() {}, minispieleAktiv: false, onMinispiele() {} };
  assert.match(html(app.KompaktKopf, props), /class="kompakt-kopf"/);
  assert.match(html(app.KompaktKopf, { ...props, offen: true }), /class="kompakt-kopf offen"/);
});

test("Bildkopf laeuft in den Designs transparent aus, Klassisch ohne Maske", async () => {
  assert.match(QUELLE, /maskImage: "var\(--hero-maske, none\)"/);
  const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
  for (const d of ["editorial", "aurora"]) {
    const block = index.slice(index.indexOf('html[data-design="' + d + '"] {'));
    const ende = block.indexOf("}");
    assert.match(block.slice(0, ende), /--hero-maske: linear-gradient\(180deg, #000 0%, #000 52%, rgba\(0,0,0,0\.55\) 78%, transparent 100%\);/, d);
  }
  // Die Themen-Designs setzen ihre eigene Maske (oder keine) — jedes genau eine.
  for (const d of ["winter", "dorf", "mauer", "pfad", "comic"]) {
    const block = index.slice(index.indexOf('html[data-design="' + d + '"] {'));
    assert.match(block.slice(0, block.indexOf("}")), /--hero-maske: [^;]+;/, d);
  }
  // Klassisch setzt keine Variablen: es gibt keinen Block ohne data-design mit --hero-maske.
  assert.equal((index.match(/--hero-maske:/g) || []).length, 7);
});

/* ---------------- Feste Leisten in den Designs ---------------- */

test("Feste Leisten: in Ruhe durchsichtig, festgeklebt ueber die volle Breite (nur in den Designs)", async () => {
  const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(index, /html\[data-design\] \{ --klebe-grund: transparent; \}/);
  const regel = index.slice(index.indexOf("html[data-design] .klebe-flaeche.klebt::before {"));
  const block = regel.slice(0, regel.indexOf("}"));
  assert.match(block, /left: calc\(-1 \* var\(--rand-l, 0px\)\);/);
  assert.match(block, /right: calc\(-1 \* var\(--rand-r, 0px\)\);/);
  assert.match(block, /backdrop-filter: var\(--glas, none\);/);
  assert.match(block, /mask-image: linear-gradient\(180deg, #000 calc\(100% - 12px\), transparent\);/);
  // Klassisch: keine Regel ohne data-design fuer diese Klassen.
  assert.ok(!/\n\s*\.klebe-flaeche/.test(index));
  // Kategorie-Auswahl und offene Kopfzeile benutzen dieselbe Erkennung.
  assert.match(QUELLE, /useKlebeFlaeche\(messRef, 0\);/);
  assert.match(QUELLE, /useKlebeFlaeche\(kopfzeile, klebtBei, offen\);/);
  assert.equal((QUELLE.match(/var\(--klebe-grund, var\(--bg, #17171A\)\)/g) || []).length, 2);
});

test("Untere Leiste: fast deckend, auch ohne Weichzeichner (Aurora mindestens 95 %)", async () => {
  const h = html(app.UntereLeiste, { aktiv: "start", onWaehlen() {} });
  assert.match(h, /background:var\(--leiste-flaeche, var\(--sheet, var\(--surface, #1D1D21\)\)\)/);
  const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const aurora = index.slice(index.indexOf('html[data-design="aurora"] {'));
  const wert = aurora.slice(0, aurora.indexOf("}")).match(/--leiste-flaeche: rgba\((\d+),(\d+),(\d+),([\d.]+)\);/);
  assert.ok(wert, "Aurora setzt --leiste-flaeche");
  assert.ok(Number(wert[4]) >= 0.95, "Deckkraft " + wert[4]);
  // Editorial und die Themen-Designs: --sheet ist dort ohnehin deckend.
  for (const d of ["editorial", "winter", "dorf", "mauer", "pfad", "comic"]) {
    const block = index.slice(index.indexOf('html[data-design="' + d + '"] {'));
    assert.match(block.slice(0, block.indexOf("}")), /--sheet: #[0-9a-f]{6};/, d);
  }
});

/* ---------------- D: Bedienung ---------------- */

test("Regale: das „+“ sitzt in der Mitte der Leiste und oeffnet Neu hinzufuegen", () => {
  const h = html(app.UntereLeiste, { aktiv: "start", onWaehlen() {}, onPlus() {}, plusLabel: "Filme" });
  const reihe = [...h.matchAll(/<button[^>]*?(?:aria-label="([^"]*)")?[^>]*>/g)].map((m) => m[1] || "");
  assert.equal(reihe.length, 5, "vier Punkte und das Plus");
  assert.match(h, /<span>Bibliothek<\/span><\/button><div[^>]*><button[^>]*aria-label="Neu hinzufügen \(Filme\)"/);
  // Ohne onPlus (etwa in Tests alter Art) bleibt die Leiste bei vier Punkten.
  assert.equal((html(app.UntereLeiste, { aktiv: "start", onWaehlen() {} }).match(/<button/g) || []).length, 4);
  // Am Desktop steht es in der Navigation oben.
  assert.match(html(app.KopfNavigation, { aktiv: "start", onWaehlen() {}, onPlus() {}, plusLabel: "Serien" }), /aria-label="Neu hinzufügen \(Serien\)"/);
  assert.match(QUELLE, /function neuHinzufuegen\(\) \{[\s\S]{0,400}setActiveTab\(category\);\s*setMode\("suche"\);/);
  // Der breite Knopf bleibt nur in Klassisch.
  assert.match(QUELLE, /\{!mitStart && \(\s*<button\s*onClick=\{\(\) => setMode\("suche"\)\}\s*className="neu-knopf"/);
});

test("Am Schauen: Stremio, +1, Bewerten und das Menue in einer Reihe", () => {
  const h = html(app.AmSchauenZeile, {
    eintrag: { id: "s", category: "series", title: "Dark", watchlist: true, amSchauen: true, imdbId: "tt5753856", episodesPerSeason: [10, 8], staffelNr: 1, folgeNr: 4, seasons: [] },
    category: "series", akzent: "#fff", ausLabel: "Am Schauen", onWeiter() {}, onStand() {}, onAus() {}, onBewerten() {}, onAbbrechen() {},
  });
  const reihe = h.slice(h.indexOf('class="zeilen-knopfreihe"'));
  const stellen = ["stremio-knopf in-reihe", ">+1<", ">✓ Bewerten<", "weitere Aktionen"].map((t) => reihe.indexOf(t));
  assert.ok(stellen.every((x) => x > 0), JSON.stringify(stellen));
  assert.deepEqual([...stellen].sort((a, b) => a - b), stellen, "in dieser Reihenfolge");
  assert.match(reihe, /<span class="stremio-text">Stremio<\/span>/);
  assert.ok(!/text-overflow:ellipsis/.test(reihe), "nichts endet mit „…“");
  // Bei Platzmangel nur das Symbol (gemessen am Rand der Reihe).
  assert.match(QUELLE, /<StremioKnopf entry=\{eintrag\} category=\{category\} mitFolge inReihe nurSymbol=\{knapp\} \/>/);
  assert.match(QUELLE, /if \(el\.scrollWidth > el\.clientWidth \+ 1\) \{ z\.bedarf = el\.scrollWidth; z\.kurz = true; setKurz\(true\); \}/);
});
