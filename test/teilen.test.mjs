/**
 * Tests fuer die oeffentliche Nur-Lese-Ansicht (/teilen/) und ihren
 * Endpunkt GET /api/share.
 *
 * Die Zusagen:
 *
 *   1. /api/share beantwortet nur GET/HEAD; alles andere bekommt 405,
 *      ohne dass die Datenbank angesprochen wird.
 *   2. Im Endpunkt steht keine schreibende Abfrage, kein ensureReady,
 *      und gelesen wird in einer READ-ONLY-Transaktion.
 *   3. Ausgegeben werden nur die freigegebenen Felder.
 *   4. Die Seite zeigt Kategorien, die drei Unter-Reiter, den
 *      Nur-Lese-Hinweis — und ausser den Reitern keinen einzigen Knopf.
 *   5. Die Seite spricht nur /api/share an.
 *   6. Die Noten folgen dem Link (?anzeige=sterne) bzw. der Einstellung.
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

import handler, { sammlungFuerTeilen, FREIGEGEBENE_FELDER } from "../api/share.js";

const GEPRUEFT = [
  "teilenLink",
  "teilenSterneAnzeige",
  "teilenListen",
  "TeilenLinkEinstellung",
  "entryScore",
  "ELO_START",
  "CATEGORIES",
];

const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const SHARE_QUELLE = await readFile(new URL("../api/share.js", import.meta.url), "utf8");

async function ladeLogik() {
  const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-teilen-"));
  const datei = join(verzeichnis, "teilen.mjs");
  const projekt = new URL("../node_modules/", import.meta.url).href;
  const mitPfaden = code.replace(
    /from\s+"(react[^"]*)"/g,
    (_, name) => 'from "' + projekt + name + '/index.js"'
  );
  // TeilenSeite wird von App.jsx selbst schon ausgefuehrt.
  await writeFile(datei, mitPfaden + "\nexport { " + GEPRUEFT.join(", ") + " };\n");
  return await import(pathToFileURL(datei).href);
}

const app = await ladeLogik();
// TeilenSeite exportiert App.jsx selbst (fuer den Einstieg src/teilen.jsx).
const { TeilenSeite } = app;

function text(markup) {
  return markup.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function antwort() {
  const r = { status: null, body: null, headers: {} };
  return {
    r,
    setHeader(k, v) { r.headers[k] = v; },
    status(code) { r.status = code; return this; },
    json(b) { r.body = b; return this; },
  };
}

const V = { story: 9, charaktere: 7, unterhaltung: 8.5, emotion: 6, inszenierung: 7.5, schauspiel: 8, sound: 9.5 };
const eintrag = (id, title, extra = {}) => ({
  id, category: "movie", title, poster: "", values: { ...V }, personal: 8, seasons: [],
  elo: 1000, watchlist: false, amSchauen: false, createdAt: 1, updatedAt: 1, ...extra,
});

const DATEN = {
  movie: [
    eintrag("a", "Film A"),
    eintrag("b", "Film B", { personal: 10, releaseYear: 2001, director: "Regie B" }),
    eintrag("w", "Vorgemerkt", { values: {}, personal: null, watchlist: true }),
  ],
  series: [
    eintrag("s", "Laufende Serie", {
      category: "series", watchlist: true, amSchauen: true, values: {}, personal: null,
      staffelNr: 2, folgeNr: 4, episodesPerSeason: [8, 10],
    }),
  ],
  anime: [], kids: [], adultanim: [], doku: [], comedy: [], game: [],
};

/* ---------------------------------------------------------------- */

test("/api/share: nur GET — alles andere 405, ohne Datenbank", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const res = antwort();
    await handler({ method }, res);
    assert.equal(res.r.status, 405, method);
    assert.equal(res.r.headers.Allow, "GET, HEAD");
  }
  /* GET ohne konfigurierte Datenbank: ein lesbarer Fehler, kein Absturz.
     (Eine echte Datenbank gibt es in den Tests nicht.) */
  const res = antwort();
  await handler({ method: "GET" }, res);
  assert.equal(res.r.status, 500);
  assert.match(res.r.body.error, /Datenbank/);
});

test("/api/share: keine schreibende Abfrage, kein ensureReady, READ-ONLY-Transaktion", () => {
  const ohneKommentare = SHARE_QUELLE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const wort of ["INSERT", "UPDATE", "DELETE", "ALTER", "CREATE", "DROP", "TRUNCATE", "ensureReady"]) {
    assert.ok(!new RegExp("\\b" + wort + "\\b").test(ohneKommentare), wort + " steht im Endpunkt");
  }
  assert.match(ohneKommentare, /readOnly: true/);
  assert.equal((ohneKommentare.match(/sql`/g) || []).length, 2, "genau zwei Abfragen, beide SELECT");
  assert.equal((ohneKommentare.match(/sql`SELECT /g) || []).length, 2);
});

test("/api/share: gruppiert nach Kategorie, Staffeln dabei, nur freigegebene Felder", () => {
  const zeilen = [
    { id: "x", category: "series", title: "Serie", poster: "p", backdrop: "geheim", story: 8, charaktere: 8, unterhaltung: 8, emotion: 8, inszenierung: 8, schauspiel: 8, sound: 8, personal: 8, created_at: 5, updated_at: 6, watchlist: false, am_schauen: false, imdb_rating: 7.1 },
    { id: "y", category: "game", title: "Spiel", gameplay: 9, story: 9, charaktere: 9, welt: 9, grafik: 9, wiederspielwert: 9, personal: 9, created_at: 1, updated_at: 1 },
  ];
  const staffeln = [
    { id: 1, item_id: "x", season_number: 1, story: 7, charaktere: 7, unterhaltung: 7, emotion: 7, inszenierung: 7, schauspiel: 7, sound: 7, personal: 7, weight: 1 },
    { id: 2, item_id: "fremd", season_number: 1, story: 1, charaktere: 1, unterhaltung: 1, emotion: 1, inszenierung: 1, schauspiel: 1, sound: 1, personal: 1, weight: 1 },
  ];
  const aus = sammlungFuerTeilen(zeilen, staffeln);
  assert.deepEqual(Object.keys(aus).sort(), [...app.CATEGORIES.map((c) => c.key)].sort());
  assert.equal(aus.series.length, 1);
  assert.equal(aus.game.length, 1);
  assert.equal(aus.series[0].seasons.length, 1);
  for (const feld of Object.keys(aus.series[0])) assert.ok(FREIGEGEBENE_FELDER.includes(feld), feld);
  assert.ok(!("backdrop" in aus.series[0]));
  assert.ok(!("imdbRating" in aus.series[0]));
});

test("Die Unter-Reiter: Bewertet nach Note, Am Schauen, Watchlist", () => {
  const l = app.teilenListen(DATEN.movie);
  assert.deepEqual(l.bewertet.map((e) => e.id), ["b", "a"]);
  assert.equal(l.bewertet[0].score, app.entryScore(DATEN.movie[1], "movie"));
  assert.deepEqual(l.watchlist.map((e) => e.id), ["w"]);
  assert.deepEqual(app.teilenListen(DATEN.series).amSchauen.map((e) => e.id), ["s"]);
  assert.deepEqual(app.teilenListen(DATEN.series).watchlist, []);
});

test("Teilen-Seite: Kategorien, drei Unter-Reiter, Hinweis, Rangliste — und sonst keine Knoepfe", () => {
  const html = renderToStaticMarkup(createElement(TeilenSeite, { anfangsDaten: DATEN }));
  const t = text(html);
  assert.ok(t.includes("Nur-Lese-Ansicht · kein Login nötig"));
  for (const c of app.CATEGORIES) assert.ok(t.includes(c.label), c.label);
  for (const r of ["Bewertet", "Am Schauen", "Watchlist"]) assert.ok(t.includes(r), r);
  assert.ok(t.includes("Film B") && t.includes("Film A"));
  assert.ok(t.includes("2001") && t.includes("Regie B"), "Jahr/Regie");
  assert.ok(t.indexOf("Film B") < t.indexOf("Film A"), "nach Note sortiert");
  // Nur die Reiter sind Knoepfe: 8 Kategorien + 3 Unter-Reiter.
  assert.equal((html.match(/<button/g) || []).length, app.CATEGORIES.length + 3);
  assert.equal((html.match(/role="tab"/g) || []).length, app.CATEGORIES.length + 3);
  assert.ok(!/<input|<textarea|<select|<form/.test(html), "keine Eingabefelder");
  for (const wort of ["Bearbeiten", "Löschen", "Neu hinzufügen", "Ansehen", "Statistik", "Kupfer", "XP"]) {
    assert.ok(!t.includes(wort), wort + " steht auf der Teilen-Seite");
  }
});

test("Teilen-Seite spricht nur /api/share an", () => {
  const start = QUELLE.indexOf("TEILEN — oeffentliche Nur-Lese-Ansicht");
  const teil = QUELLE.slice(start, QUELLE.indexOf("export { TeilenSeite };"));
  const aufrufe = teil.match(/fetch\([^)]*\)/g) || [];
  assert.deepEqual(aufrufe, ['fetch("/api/share")']);
  assert.ok(!/\bapi\.\w+\(/.test(teil), "kein Aufruf des schreibfaehigen API-Clients");
});

test("Anzeigemodus folgt dem Link, sonst der Einstellung des Geraets", () => {
  assert.equal(app.teilenSterneAnzeige("?anzeige=sterne"), true);
  assert.equal(app.teilenSterneAnzeige("?anzeige=zahl"), false);
  assert.equal(app.teilenSterneAnzeige(""), false, "ohne localStorage: Zahl");
  assert.equal(app.teilenLink("https://x.de", true), "https://x.de/teilen/?anzeige=sterne");
  assert.equal(app.teilenLink("https://x.de", false), "https://x.de/teilen/");
});

test("Daten-Panel: Abschnitt Teilen mit Link und Kopier-Knopf", () => {
  const html = renderToStaticMarkup(createElement(app.TeilenLinkEinstellung, { sterne: true }));
  assert.ok(text(html).includes("Teilen-Link kopieren"));
  assert.ok(html.includes('value="/teilen/?anzeige=sterne"'));
  assert.match(QUELLE, /<StatsAbschnitt\s+titel="Teilen"/);
});
