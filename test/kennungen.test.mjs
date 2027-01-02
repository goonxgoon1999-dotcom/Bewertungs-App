/**
 * Tests fuer Abschnitt A: feste Kennungen je Titel und die Erkennung
 * vorhandener Titel.
 *
 *   1. DB: drei Spalten kommen nur ergaenzend dazu.
 *   2. Anlegen/Speichern schreibt die Kennungen nur, wenn sie in der
 *      Anfrage stehen; ungueltige Formen werden zu null.
 *   3. Suche und Empfehlungen liefern die Kennungen mit.
 *   4. Empfehlungen: Regie nur mit job "Director"; Kurzfilme raus,
 *      unbekannte Laufzeit nach hinten.
 *   5. Client: Abgleich erst ueber die Kennung, dann Titel + Jahr,
 *      dann Kurzform mit gleichem Jahr; Status statt Knoepfen;
 *      Nachtrag nur bei passendem Jahr.
 *
 * Kein Postgres, keine echten APIs: Treiber und fetch sind ersetzt.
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

/* ------------------------------------------------------------ Server */

const STUB = `
export const anweisungen = [];
function fuegeZusammen(strings, werte) {
  let text = strings[0];
  for (let i = 0; i < werte.length; i++) text += "$" + (i + 1) + strings[i + 1];
  return text;
}
function zeile() {
  return { id: "movie_1", category: "movie", title: "Titel", poster: "", watchlist: true,
           created_at: 1, updated_at: 1, quell_id: "tmdb:movie:5", tmdb_id: null, imdb_id: null };
}
function antwort(text) {
  if (/SELECT\\s+id\\s+FROM\\s+media_items/i.test(text)) return [{ id: "movie_1" }];
  if (/RETURNING \\*/i.test(text) && /media_items/i.test(text)) return [zeile()];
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
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-kennungen-"));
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

function antwortObjekt() {
  const res = {
    status_: 0, body: null, headers: {},
    setHeader(n, w) { res.headers[n] = w; },
    status(c) { res.status_ = c; return res; },
    json(b) { res.body = b; return res; },
  };
  return res;
}

const api = await ladeItems();
const start = await (async () => {
  await api.items({ query: {}, body: {}, method: "GET" }, antwortObjekt());
  return [...api.stub.anweisungen];
})();

async function ruf(req) {
  api.stub.anweisungen.length = 0;
  const res = antwortObjekt();
  await api.items({ query: {}, body: {}, ...req }, res);
  return { res, anweisungen: [...api.stub.anweisungen] };
}

test("DB: quell_id, tmdb_id und imdb_id kommen nur ergaenzend dazu", () => {
  const zu = start.filter((a) => /quell_id|tmdb_id|imdb_id/.test(a.text));
  assert.equal(zu.length, 6);
  for (const a of zu) assert.match(a.text, /^ALTER TABLE (media_items|abgebrochen) ADD COLUMN IF NOT EXISTS (quell_id|tmdb_id|imdb_id) TEXT$/);
});

test("Anlegen ohne Kennungen: keine zusaetzliche Anweisung (wie bisher)", async () => {
  const { anweisungen } = await ruf({ method: "POST", body: { category: "movie", title: "X", watchlist: true } });
  assert.ok(!anweisungen.some((a) => /quell_id/.test(a.text)));
});

test("Anlegen mit Kennungen: eine UPDATE-Anweisung in derselben Transaktion, ungueltige Form -> null", async () => {
  const { res, anweisungen } = await ruf({
    method: "POST",
    body: { category: "movie", title: "X", watchlist: true, quellId: "tmdb:movie:671", imdbId: "kaputt" },
  });
  assert.equal(res.status_, 201);
  const k = anweisungen.filter((a) => /quell_id = CASE/.test(a.text));
  assert.equal(k.length, 1);
  // Werte: quellIdDa, quellId, tmdbIdDa, tmdbId, imdbIdDa, imdbId, medienartDa, medienart, id
  assert.deepEqual(k[0].werte, [true, "tmdb:movie:671", false, null, true, null, false, null, k[0].werte[8]]);
  assert.equal(res.body.quellId, "tmdb:movie:5", "Antwort aus der vollstaendigen Zeile");
});

test("Speichern ohne Kennungsfelder laesst die gespeicherten stehen", async () => {
  const { anweisungen } = await ruf({
    method: "PUT", query: { id: "movie_1" }, body: { category: "movie", title: "X", watchlist: true },
  });
  assert.ok(!anweisungen.some((a) => /quell_id/.test(a.text)));
});

/* Suche */

function mitFetch(routen, arbeit) {
  const echt = globalThis.fetch;
  globalThis.fetch = async (url) => {
    for (const [merkmal, antwort] of routen) {
      if (!String(url).includes(merkmal)) continue;
      const daten = typeof antwort === "function" ? antwort(String(url)) : antwort;
      return { ok: true, status: 200, statusText: "OK", json: async () => daten };
    }
    return { ok: true, status: 200, statusText: "OK", json: async () => ({ results: [] }) };
  };
  return arbeit().finally(() => { globalThis.fetch = echt; });
}

const { default: suche } = await import("../api/search.js");

test("Suche: TMDB-Filme tragen quellId/tmdbId, TVMaze-Serien ihre Kennung und IMDb", async () => {
  const filme = await mitFetch([["/search/movie", { results: [
    { id: 673, title: "Harry Potter und der Gefangene von Askaban", original_title: "Harry Potter and the Prisoner of Azkaban", release_date: "2004-05-31" },
  ] }]], async () => {
    const res = antwortObjekt();
    await suche({ query: { title: "harry", category: "movie" } }, res);
    return res.body.results;
  });
  assert.equal(filme[0].quellId, "tmdb:movie:673");
  assert.equal(filme[0].tmdbId, "tmdb:movie:673");

  const serien = await mitFetch([
    ["api.tvmaze.com", [{ show: { id: 169, name: "Breaking Bad", premiered: "2008-01-20", externals: { imdb: "tt0903747" } } }]],
    ["/search/tv", { results: [{ id: 1396, name: "Breaking Bad", original_name: "Breaking Bad", first_air_date: "2008-01-20" }] }],
  ], async () => {
    const res = antwortObjekt();
    await suche({ query: { title: "breaking", category: "series" } }, res);
    return res.body.results;
  });
  assert.equal(serien[0].quellId, "tvmaze:169");
  assert.equal(serien[0].imdbId, "tt0903747");
  assert.equal(serien[0].tmdbId, "tmdb:tv:1396");
});

/* Empfehlungen */

const { default: empfehlungen, istKurzfilm, kennungenVon } = await import("../api/recommendations.js");

const MOVIE_GENRES = { genres: [{ id: 28, name: "Action" }] };

async function filmEmpfehlungen(details, profilExtra) {
  return mitFetch([
    ["/genre/movie/list", MOVIE_GENRES],
    ["/search/person", { results: [{ id: 19271, name: "Joe Russo" }] }],
    ["/discover/movie", (url) => ({ results: url.includes("with_crew=")
      ? [{ id: 545611, title: "Everything Everywhere All at Once", original_title: "Everything Everywhere All at Once", release_date: "2022-03-24", genre_ids: [28], vote_average: 7.8 }]
      : [
          { id: 1, title: "Langfilm", release_date: "2010-01-01", genre_ids: [28], vote_average: 7 },
          { id: 2, title: "Inception: The Cobol Job", release_date: "2010-01-01", genre_ids: [28], vote_average: 7 },
        ] })],
    ["/movie/545611?", details],
    ["/movie/1?", { runtime: 120, imdb_id: "tt0000001", credits: { crew: [] } }],
    ["/movie/2?", { runtime: 15, credits: { crew: [] } }],
  ], async () => {
    const res = antwortObjekt();
    await empfehlungen({ method: "GET", query: { category: "movie", profil: JSON.stringify({
      genres: [{ name: "Action", gewicht: 1 }], regie: [{ name: "Joe Russo", gewicht: 1 }],
      studios: [], jahrzehnte: [], titel: [], ...profilExtra,
    }) } }, res);
    return res.body.results;
  });
}

test("Empfehlungen: Produzent ist keine Regie — keine Begruendung 'von Joe Russo'", async () => {
  const r = await filmEmpfehlungen({ runtime: 139, credits: { crew: [
    { name: "Joe Russo", job: "Producer" }, { name: "Daniel Kwan", job: "Director" },
  ] } }, { titel: [{ name: "a", gewicht: 1 }] });
  const eeaao = r.find((v) => v.title.startsWith("Everything"));
  assert.ok(eeaao);
  assert.ok(!/Joe Russo/.test(eeaao.begruendung), eeaao.begruendung);
});

test("Empfehlungen: echte Regie (job Director) wird genannt", async () => {
  const r = await filmEmpfehlungen({ runtime: 139, credits: { crew: [{ name: "Joe Russo", job: "Director" }] } }, { titel: [{ name: "b", gewicht: 1 }] });
  const eeaao = r.find((v) => v.title.startsWith("Everything"));
  assert.match(eeaao.begruendung, /von Joe Russo/);
});

test("Empfehlungen: Kurzfilm unter 40 Minuten faellt heraus, Kennungen gehen mit", async () => {
  const r = await filmEmpfehlungen({ runtime: 139, credits: { crew: [] } }, { titel: [{ name: "c", gewicht: 1 }] });
  assert.ok(!r.some((v) => v.title === "Inception: The Cobol Job"));
  const lang = r.find((v) => v.title === "Langfilm");
  assert.equal(lang.quellId, "tmdb:movie:1");
  assert.equal(lang.imdbId, "tt0000001");
  assert.equal(istKurzfilm({ art: "movie", laufzeit: 39 }), true);
  assert.equal(istKurzfilm({ art: "movie", laufzeit: 40 }), false);
  assert.equal(istKurzfilm({ art: "movie", laufzeit: null }), false, "unbekannt bleibt");
  assert.deepEqual(kennungenVon({ art: "mal", quellId: 5 }), { quellId: "mal:5" });
});

/* ------------------------------------------------------------ Client */

const GEPRUEFT = [
  "bestandAufbauen", "findeImBestand", "bestandStatusText", "kennungenZumEintrag", "TrefferZeile",
  "nachtragAufStand",
];
async function ladeApp() {
  const quelle = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  const { code } = await transform(quelle, { loader: "jsx", format: "esm" });
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-kennungen-app-"));
  const datei = join(verzeichnis, "app.mjs");
  const projekt = new URL("../node_modules/", import.meta.url).href;
  const mitPfaden = code.replace(/from\s+"(react[^"]*)"/g, (_, n) => 'from "' + projekt + n + '/index.js"');
  await writeFile(datei, mitPfaden + "\nexport { " + GEPRUEFT.join(", ") + " };\n");
  return await import(pathToFileURL(datei).href);
}
const app = await ladeApp();

const items = {
  movie: [
    { id: "hp3", title: "Harry Potter 3", releaseYear: 2004, quellId: "tmdb:movie:673", watchlist: false },
    { id: "sc", title: "Shang-Chi", releaseYear: 2021, watchlist: false },
    { id: "dune84", title: "Dune", releaseYear: 1984, watchlist: false },
    { id: "rh", title: "Rush Hour", releaseYear: 1998, watchlist: false },
  ],
  series: [{ id: "bb", title: "Breaking Bad", releaseYear: 2008, watchlist: true, amSchauen: true, quellId: "tvmaze:169" }],
};
const noten = new Map([["hp3", 9], ["sc", 7.5], ["rh", 8.67]]);
const bestand = app.bestandAufbauen(items, [{ id: "ab1", category: "movie", title: "Tenet" }], noten);

test("Abgleich 1: ueber die Kennung, auch bei ganz anderem Titel", () => {
  const r = app.findeImBestand(bestand, { title: "Harry Potter und der Gefangene von Askaban", year: 2004, quellId: "tmdb:movie:673" }, "movie");
  assert.equal(r.id, "hp3");
  assert.equal(app.bestandStatusText(r, "movie", false), "✓ bewertet 9.00");
  assert.equal(app.bestandStatusText(r, "movie", true), "✓ bewertet 4,5 ★");
});

test("Abgleich 2: Titel + Jahr — ein Remake mit anderem Jahr ist etwas anderes", () => {
  assert.equal(app.findeImBestand(bestand, { title: "Dune", year: 2021 }, "movie"), null);
  assert.equal(app.findeImBestand(bestand, { title: "Dune", year: 1984 }, "movie").id, "dune84");
  assert.equal(app.findeImBestand(bestand, { title: "Dune" }, "movie").id, "dune84", "ohne Jahr wie bisher");
  // Gleiche Quelle, andere Kennung: nicht derselbe Titel.
  assert.equal(app.findeImBestand(bestand, { title: "Harry Potter 3", year: 2004, quellId: "tmdb:movie:999" }, "movie"), null);
});

test("Abgleich 3: Kurzform nur bei gleichem Jahr (Shang-Chi)", () => {
  const r = app.findeImBestand(bestand, { title: "Shang-Chi and the Legend of the Ten Rings", year: 2021 }, "movie");
  assert.equal(r && r.id, "sc");
  assert.equal(app.findeImBestand(bestand, { title: "Shang-Chi and the Legend of the Ten Rings", year: 2024 }, "movie"), null);
  assert.equal(app.findeImBestand(bestand, { title: "Shang-Chi and the Legend of the Ten Rings" }, "movie"), null);
});

test("Ueber alle Listen und Kategorien — mit Kategorie im Status", () => {
  const rh = app.findeImBestand(bestand, { title: "Rush Hour", year: 1998 }, "comedy");
  assert.equal(app.bestandStatusText(rh, "comedy", false), "✓ in Filme bewertet 8.67");
  const bb = app.findeImBestand(bestand, { title: "Breaking Bad (US)", quellId: "tvmaze:169" }, "series");
  assert.equal(app.bestandStatusText(bb, "series", false), "✓ am Schauen");
  const tenet = app.findeImBestand(bestand, { title: "Tenet", year: 2020 }, "movie");
  assert.equal(app.bestandStatusText(tenet, "movie", false), "abgebrochen");
  assert.equal(app.findeImBestand(bestand, { title: "Rush Hour", year: 2016, quellId: "tmdb:tv:66" }, "comedy"), null, "Serie von 2016 ist nicht der Film");
});

test("Suchergebnis: Status statt der drei Knoepfe", () => {
  const html = renderToStaticMarkup(createElement(app.TrefferZeile, {
    treffer: { title: "Harry Potter und der Gefangene von Askaban", year: 2004 },
    vorhanden: true, vorhandenText: "✓ bewertet 9.00", onOeffnen() {},
    onWatchlist() {}, onBewerten() {}, onAbgebrochen() {},
  }));
  assert.ok(html.includes("✓ bewertet 9.00"));
  assert.ok(!html.includes("+ Watchlist") && !html.includes(">Bewerten<") && !html.includes(">Abgebrochen<"));
});

test("Nachtrag: Kennungen nur bei passendem Jahr und nur, wo sie fehlen", () => {
  assert.deepEqual(app.kennungenZumEintrag({ releaseYear: 2010 }, { year: 2010, quellId: "tmdb:movie:1", imdbId: "tt1" }), { quellId: "tmdb:movie:1", imdbId: "tt1" });
  assert.deepEqual(app.kennungenZumEintrag({ releaseYear: 1984 }, { year: 2021, quellId: "tmdb:movie:2" }), {});
  assert.deepEqual(app.kennungenZumEintrag({ releaseYear: 2010, quellId: "x" }, { year: 2010, quellId: "tmdb:movie:1" }), {});
});

/* Nachtrag waehrend laufender Bearbeitung: Die Schleife rechnet gegen
   einen Abzug vom Beginn des Durchgangs. Was inzwischen gespeichert
   wurde, darf sie nicht zurueckschreiben. */
test("Nachtrag: nur Felder, die seit dem Abzug niemand angefasst hat", () => {
  const abzug = { id: "m1", poster: "", releaseYear: null, genre: [], watchCount: 7 };
  const jetzt = { id: "m1", poster: "https://x/handgesetzt.jpg", releaseYear: null, genre: [], watchCount: 9 };
  const aenderung = { poster: "https://x/auto.jpg", posterSource: "auto", releaseYear: 2001, genre: ["Animation"], quellId: "tmdb:movie:129" };
  assert.deepEqual(app.nachtragAufStand(abzug, jetzt, aenderung), {
    posterSource: "auto", releaseYear: 2001, genre: ["Animation"], quellId: "tmdb:movie:129",
  });
  // Unveraendert: alles geht durch.
  assert.deepEqual(app.nachtragAufStand(abzug, { ...abzug }, aenderung), aenderung);
  assert.deepEqual(app.nachtragAufStand(abzug, jetzt, {}), {});
});

test("Nachlade-Schleife: schreibt auf dem Stand von jetzt, umgezogene Eintraege bleiben unangetastet", async () => {
  const quelle = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(quelle, /const itemsJetzt = useRef\(items\);\n\s*itemsJetzt\.current = items;/);
  const start = quelle.indexOf("const saved = await api.update(job.entry.id, {");
  const davor = quelle.slice(start - 900, start);
  assert.match(davor, /const jetzt = \(itemsJetzt\.current\[job\.catKey\] \|\| \[\]\)\.find\(\(f\) => f\.id === job\.entry\.id\);\s*if \(!jetzt\) continue;/);
  assert.match(davor, /nachtragAufStand\(job\.entry, jetzt, aenderung\)/);
  const aufruf = quelle.slice(start, quelle.indexOf("});", start));
  assert.match(aufruf, /\.\.\.jetzt,/);
  assert.match(aufruf, /seasons: jetzt\.seasons \|\| \[\]/);
  assert.match(aufruf, /\.\.\.ergaenzt,/);
  assert.doesNotMatch(aufruf, /\.\.\.job\.entry/);
});
