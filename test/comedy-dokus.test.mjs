/**
 * Tests fuer Abschnitt B: Comedy und Dokus.
 *
 *   1. "Sitcoms/Comedy" heisst "Comedy" (nur der Name).
 *   2. Filme und Serien in Dokus/Comedy: Art im Suchtreffer, gespeichert
 *      am Eintrag, Poster-Abfrage nur im passenden TMDB-Bereich.
 *   3. Nach Comedy verschieben: Vorausfuellung (auch mit Staffeln), der
 *      Server laesst Staffel-Zeilen unangetastet und zeigt sie in Comedy
 *      nicht.
 *
 * (Die Kriterien-Formeln und der Kontrollwert Rush Hour stehen in
 * kriterien-reduzierung.test.mjs.)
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

process.env.TMDB_API_KEY = "test-key";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgres://stub/stub";

/* ------------------------------------------------------------ Client */

const GEPRUEFT = [
  "CATEGORIES", "comedyVorbelegung", "medienartVon", "TrefferZeile", "computeFinalScore", "mitKonsistenzFeldern",
];
const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
async function ladeApp() {
  const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-comedy-"));
  const datei = join(verzeichnis, "app.mjs");
  const projekt = new URL("../node_modules/", import.meta.url).href;
  const mitPfaden = code.replace(/from\s+"(react[^"]*)"/g, (_, n) => 'from "' + projekt + n + '/index.js"');
  await writeFile(datei, mitPfaden + "\nexport { " + GEPRUEFT.join(", ") + " };\n");
  return await import(pathToFileURL(datei).href);
}
const app = await ladeApp();

test("Comedy heisst 'Comedy' — Schluessel bleibt comedy", () => {
  const c = app.CATEGORIES.find((k) => k.key === "comedy");
  assert.equal(c.label, "Comedy");
  assert.equal(c.singular, "Comedy");
  assert.ok(!app.CATEGORIES.some((k) => /Sitcom/.test(k.label + k.singular)));
});

test("Nach Comedy: Vorausfuellung aus den alten Werten (Rush Hour)", () => {
  const rushHour = {
    category: "movie", values: { story: 8, charaktere: 9, unterhaltung: 10, emotion: 7, inszenierung: 8, schauspiel: 9.5, sound: 8 },
    personal: 9.9, seasons: [],
  };
  const { values, personal } = app.comedyVorbelegung(rushHour);
  assert.equal(values.unterhaltung, 10);
  assert.equal(values.inszenierung, 10);
  assert.equal(values.emotion, 10);
  assert.equal(values.charaktere, 9);
  assert.equal(values.schauspiel, 9.5);
  assert.equal(personal, 9.9);
  // Story und Sound bleiben stehen und zaehlen nicht mit.
  assert.equal(values.story, 8);
  assert.equal(app.computeFinalScore(app.mitKonsistenzFeldern("comedy", values), personal, "comedy"), 9.7);
});

test("Nach Comedy: bei Staffeln der Gesamtdurchschnitt (nach Gewicht)", () => {
  const serie = {
    category: "series", values: {}, personal: null,
    seasons: [
      { values: { unterhaltung: 8, charaktere: 6, schauspiel: 7 }, personal: 8, weight: 1 },
      { values: { unterhaltung: 10, charaktere: 9, schauspiel: 9 }, personal: 10, weight: 1 },
    ],
  };
  const { values, personal } = app.comedyVorbelegung(serie);
  assert.equal(values.unterhaltung, 9);
  assert.equal(values.charaktere, 7.5);
  assert.equal(values.schauspiel, 8);
  assert.equal(personal, 9);
});

test("Film oder Serie: aus dem Treffer, dem Feld oder der TMDB-Kennung — nur in Dokus/Comedy", () => {
  assert.equal(app.medienartVon("comedy", { art: "tv" }), "tv");
  assert.equal(app.medienartVon("doku", { tmdbId: "tmdb:movie:5" }), "movie");
  assert.equal(app.medienartVon("comedy", { medienart: "movie", art: "tv" }), "movie");
  assert.equal(app.medienartVon("movie", { art: "tv" }), undefined);
  const html = renderToStaticMarkup(createElement(app.TrefferZeile, {
    treffer: { title: "The Office", year: 2005 }, artLabel: "Serie", onWatchlist() {}, onBewerten() {},
  }));
  assert.ok(html.includes("2005 · Serie"));
});

test("Die Aktion steht in der Detailansicht nur bei Filmen und Serien", () => {
  assert.match(QUELLE, /const NACH_COMEDY_AUS = \["movie", "series"\];/);
  assert.match(QUELLE, /Nach Comedy verschieben/);
  // Elo und Duelle auf Startwert, Art aus der alten Kategorie.
  assert.match(QUELLE, /medienart: von === "series" \? "tv" : "movie",\s+elo: ELO_START,\s+duels: 0,\s+siege: 0,/);
});

/* ------------------------------------------------------------ Server */

function mitFetch(routen, arbeit) {
  const echt = globalThis.fetch;
  const gerufen = [];
  globalThis.fetch = async (url) => {
    gerufen.push(String(url));
    for (const [merkmal, antwort] of routen) {
      if (!String(url).includes(merkmal)) continue;
      return { ok: true, status: 200, statusText: "OK", json: async () => antwort };
    }
    return { ok: true, status: 200, statusText: "OK", json: async () => ({ results: [] }) };
  };
  return arbeit(gerufen).finally(() => { globalThis.fetch = echt; });
}
function antwortObjekt() {
  const res = {
    status_: 0, body: null, headers: {},
    setHeader(n, w) { res.headers[n] = w; },
    status(c) { res.status_ = c; return res; },
    json(b) { res.body = b; return res; },
  };
  return res;
}

test("Suche in Comedy: Filme und Serien gemeinsam, je mit Art", async () => {
  const { default: suche } = await import("../api/search.js");
  const r = await mitFetch([
    ["/search/movie", { results: [{ id: 2109, title: "Rush Hour", release_date: "1998-09-18" }] }],
    ["/search/tv", { results: [{ id: 2316, name: "The Office", original_name: "The Office", first_air_date: "2005-03-24" }] }],
  ], async () => {
    const res = antwortObjekt();
    await suche({ query: { title: "x", category: "comedy" } }, res);
    return res.body.results;
  });
  assert.deepEqual(r.map((t) => [t.title, t.art]), [["Rush Hour", "movie"], ["The Office", "tv"]]);
});

test("Poster-Abfrage: mit art=tv nur der Serienbereich", async () => {
  const { default: poster } = await import("../api/poster.js");
  const gerufen = await mitFetch([], async (g) => {
    await poster({ query: { title: "Rush Hour Serie", category: "comedy", art: "tv" } }, antwortObjekt());
    return g;
  });
  assert.ok(gerufen.some((u) => u.includes("/search/tv")));
  assert.ok(!gerufen.some((u) => u.includes("/search/movie")));
  assert.ok(!gerufen.some((u) => u.includes("itunes")));
});

const STUB = `
export const anweisungen = [];
function fuegeZusammen(strings, werte) {
  let text = strings[0];
  for (let i = 0; i < werte.length; i++) text += "$" + (i + 1) + strings[i + 1];
  return text;
}
function zeile(category) {
  return { id: "s1", category, title: "The Office", poster: "", watchlist: false, personal: 9,
           unterhaltung: 9, inszenierung: 9, emotion: 9, charaktere: 8, schauspiel: 8, story: 7, sound: 7,
           created_at: 1, updated_at: 1 };
}
export const steuerung = { kategorie: "comedy" };
function antwort(text) {
  if (/SELECT\\s+id\\s+FROM\\s+media_items/i.test(text)) return [{ id: "s1" }];
  if (/SELECT id, season_number FROM seasons/i.test(text)) return [{ id: 11, season_number: 1 }];
  if (/SELECT \\* FROM seasons/i.test(text)) return [{ id: 11, item_id: "s1", season_number: 1, personal: 8, weight: 1 }];
  if (/SELECT \\* FROM media_items/i.test(text)) return [zeile(steuerung.kategorie)];
  if (/RETURNING \\*/i.test(text) && /media_items/i.test(text)) return [zeile(steuerung.kategorie)];
  return [];
}
export function neon() {
  const sql = (strings, ...werte) => {
    const text = fuegeZusammen(strings, werte);
    anweisungen.push({ text, werte });
    return Promise.resolve(antwort(text));
  };
  sql.transaction = (queries) => Promise.all(queries);
  return sql;
}
`;

async function ladeItems() {
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-comedy-api-"));
  const stubDatei = join(verzeichnis, "stub.mjs");
  await writeFile(stubDatei, STUB);
  const db = await readFile(new URL("../api/_db.js", import.meta.url), "utf8");
  const dbDatei = join(verzeichnis, "_db.mjs");
  await writeFile(dbDatei, db.replace(/from\s+"@neondatabase\/serverless"/, 'from "' + pathToFileURL(stubDatei).href + '"'));
  const items = await readFile(new URL("../api/items.js", import.meta.url), "utf8");
  const itemsDatei = join(verzeichnis, "items.mjs");
  await writeFile(itemsDatei, items.replace(/from\s+"\.\/_db\.js"/, 'from "' + pathToFileURL(dbDatei).href + '"'));
  return {
    items: (await import(pathToFileURL(itemsDatei).href)).default,
    stub: await import(pathToFileURL(stubDatei).href),
  };
}
const api = await ladeItems();
await api.items({ query: {}, body: {}, method: "GET" }, antwortObjekt());

test("DB: medienart kommt nur ergaenzend dazu", async () => {
  // Der erste Aufruf oben hat ensureReady laufen lassen.
  const alle = [...api.stub.anweisungen];
  const zu = alle.filter((a) => /medienart/.test(a.text));
  assert.equal(zu.length, 1);
  assert.match(zu[0].text, /^ALTER TABLE media_items ADD COLUMN IF NOT EXISTS medienart TEXT$/);
});

test("Umzug einer Serie nach Comedy: Staffel-Zeilen werden nicht angefasst", async () => {
  api.stub.anweisungen.length = 0;
  const res = antwortObjekt();
  await api.items({
    method: "PUT", query: { id: "s1" },
    body: {
      category: "comedy", title: "The Office", watchlist: false, personal: 9, medienart: "tv", elo: 1000, duels: 0, siege: 0,
      values: { unterhaltung: 9, inszenierung: 9, emotion: 9, charaktere: 8, schauspiel: 8, story: 7, sound: 7 },
      seasons: [],
    },
  }, res);
  assert.equal(res.status_, 200, JSON.stringify(res.body));
  const an = api.stub.anweisungen;
  assert.ok(!an.some((a) => /(DELETE FROM seasons|INSERT INTO seasons|UPDATE seasons)/.test(a.text)), "keine Schreibanweisung an seasons");
  assert.deepEqual(res.body.seasons, []);
  assert.equal(res.body.medienart, null, "Stub-Zeile ohne Spalte");
  const k = an.find((a) => /medienart = CASE/.test(a.text));
  assert.ok(k && k.werte.includes("tv"));
});

test("Liste: in Comedy werden vorhandene Staffel-Zeilen nicht mitgeliefert", async () => {
  api.stub.steuerung.kategorie = "comedy";
  const res = antwortObjekt();
  await api.items({ method: "GET", query: {}, body: {} }, res);
  assert.deepEqual(res.body.comedy[0].seasons, []);
  api.stub.steuerung.kategorie = "series";
  const res2 = antwortObjekt();
  await api.items({ method: "GET", query: {}, body: {} }, res2);
  assert.equal(res2.body.series[0].seasons.length, 1, "in Serien weiterhin da");
});

/* Punkt 7 (gesehene Zeit): Der Umzug nimmt Laufzeit und Zaehler mit.
   nachComedySpeichern schickt den ganzen Eintrag samt der vier
   Laufzeit-Felder und dem Zaehler; der Server schreibt sie dann auch. */
test("Umzug eines Films nach Comedy: Laufzeit und Zaehler werden mitgeschrieben", async () => {
  api.stub.anweisungen.length = 0;
  const res = antwortObjekt();
  await api.items({
    method: "PUT", query: { id: "s1" },
    body: {
      category: "comedy", title: "Rush Hour", watchlist: false, personal: 8.7, medienart: "movie", elo: 1000, duels: 0, siege: 0,
      values: { unterhaltung: 9, inszenierung: 9, emotion: 9, charaktere: 8, schauspiel: 8, story: 7, sound: 7 },
      seasons: [], watchCount: 7,
      runtimeMinutes: 98, episodeRuntime: null, episodeCount: null, episodesPerSeason: [],
    },
  }, res);
  assert.equal(res.status_, 200, JSON.stringify(res.body));
  const upd = api.stub.anweisungen.find((a) => /UPDATE media_items SET\s+category/.test(a.text));
  assert.ok(upd, "UPDATE gefunden");
  const platz = (muster) => { const m = upd.text.match(muster); assert.ok(m, String(muster)); return m.slice(1).map((n) => upd.werte[Number(n) - 1]); };
  assert.deepEqual(platz(/runtime_minutes\s*= CASE WHEN \$(\d+)::boolean THEN \$(\d+)::integer/), [true, 98]);
  assert.deepEqual(platz(/watch_count\s*= COALESCE\(\$(\d+)::integer/), [7]);
});
