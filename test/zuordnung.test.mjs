/**
 * Tests fuer Abschnitt A: Zuordnung von Treffern.
 *
 *   1. Server: Der Titel allein reicht nicht. Jahr, Art (Animation oder
 *      Realfilm) und die gespeicherte Regie grenzen ein; bei zwei gleich
 *      guten Werken bleibt die Antwort leer ("unsicher"). Quellen, die
 *      verschiedene Werke meinen, werden nicht gemischt.
 *   2. Server: Angaben zu einer festen Kennung (Treffer korrigieren,
 *      Zuordnungen pruefen), Art in der Titelsuche, lateinische Regie
 *      ueber die TMDB-Person.
 *   3. Client: aus einer unsicheren Antwort wird nichts uebernommen;
 *      "Treffer korrigieren" laesst Bewertung, Zaehler, Daten und ein
 *      eigenes Poster stehen; "Zuordnungen pruefen" findet Avatar.
 *   4. Client: Schutz gegen Doppelte auf allen Wegen.
 *
 * Kein Postgres, keine echten APIs: fetch ist ersetzt.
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

process.env.TMDB_API_KEY = "test-key";
delete process.env.OMDB_API_KEY;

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

/* Die beiden Werke namens "Avatar: The Last Airbender", so wie TVMaze
   und TMDB sie liefern (gekuerzt). Die Realserie steht vorn — genau so
   griff die alte Auswahl daneben. */
const TVMAZE_SUCHE = [
  { show: { id: 43477, name: "Avatar: The Last Airbender", premiered: "2024-02-22", type: "Scripted", image: { original: "https://x/live.jpg" }, externals: { imdb: "tt9018736" } } },
  { show: { id: 555, name: "Avatar: The Last Airbender", premiered: "2005-02-21", type: "Animation", image: { original: "https://x/zeichentrick.jpg" }, externals: { imdb: "tt0417299" } } },
];
const TMDB_SUCHE = {
  results: [
    { id: 82452, name: "Avatar: Der Herr der Elemente", original_name: "Avatar: The Last Airbender", first_air_date: "2024-02-22", genre_ids: [10759, 10765, 18], poster_path: "/live.jpg" },
    { id: 246, name: "Avatar – Der Herr der Elemente", original_name: "Avatar: The Last Airbender", first_air_date: "2005-02-21", genre_ids: [16, 10759, 10765], poster_path: "/zeichentrick.jpg" },
  ],
};
const TMDB_246 = {
  name: "Avatar – Der Herr der Elemente", first_air_date: "2005-02-21", genres: [{ id: 16 }],
  created_by: [{ id: 1, name: "Michael Dante DiMartino" }, { id: 2, name: "Bryan Konietzko" }],
  credits: { crew: [] }, external_ids: { imdb_id: "tt0417299" }, poster_path: "/zeichentrick.jpg",
  episode_run_time: [23], seasons: [{ season_number: 0, episode_count: 3 }, { season_number: 1, episode_count: 20 }, { season_number: 2, episode_count: 20 }, { season_number: 3, episode_count: 21 }],
};
const TMDB_82452 = {
  name: "Avatar: Der Herr der Elemente", first_air_date: "2024-02-22", genres: [{ id: 10759 }],
  created_by: [{ id: 3, name: "Albert Kim" }], credits: { crew: [] }, external_ids: { imdb_id: "tt9018736" },
  episode_run_time: [55], seasons: [{ season_number: 1, episode_count: 8 }],
};
const AVATAR_ROUTEN = [
  ["api.tvmaze.com/search/shows", TVMAZE_SUCHE],
  ["/search/tv", TMDB_SUCHE],
  ["/3/tv/246?", TMDB_246],
  ["/3/tv/82452?", TMDB_82452],
];

async function posterAbfrage(query, routen = AVATAR_ROUTEN) {
  const { default: poster } = await import("../api/poster.js");
  return mitFetch(routen, async () => {
    const res = antwortObjekt();
    await poster({ query }, res);
    return res.body;
  });
}

test("Avatar in Cartoons: der Zeichentrick von 2005, nicht die Realserie", async () => {
  const a = await posterAbfrage({ title: "Avatar: The Last Airbender", category: "adultanim" });
  assert.equal(a.unsicher, undefined);
  assert.equal(a.year, 2005);
  assert.equal(a.director, "Michael Dante DiMartino, Bryan Konietzko");
  assert.equal(a.quellId, "tvmaze:555");
  assert.equal(a.tmdbId, "tmdb:tv:246");
  assert.equal(a.imdbId, "tt0417299");
  assert.equal(a.url, "https://x/zeichentrick.jpg");
  assert.equal(a.episodeCount, 61);
  assert.equal(a.runtimeMinutes, 61 * 23);
});

test("Gleicher Titel in Serien ohne Jahr: mehrdeutig, nichts wird geraten", async () => {
  const a = await posterAbfrage({ title: "Avatar: The Last Airbender", category: "series" });
  assert.equal(a.unsicher, true);
  assert.equal(a.grund, "mehrdeutig");
  for (const feld of ["url", "year", "director", "runtimeMinutes", "quellId", "tmdbId", "imdbId"]) assert.equal(a[feld], null, feld);
});

test("Gleicher Titel mit gespeichertem Jahr: das Werk dieses Jahres", async () => {
  const a = await posterAbfrage({ title: "Avatar: The Last Airbender", category: "series", jahr: "2024" });
  assert.equal(a.year, 2024);
  assert.equal(a.director, "Albert Kim");
  assert.equal(a.quellId, "tvmaze:43477");
  // Ein Jahr Abweichung bleibt erlaubt (2006 statt 2005).
  const b = await posterAbfrage({ title: "Avatar: The Last Airbender", category: "series", jahr: "2006" });
  assert.equal(b.year, 2005);
});

test("Gespeicherte Regie passt nicht zum Treffer: nichts wird uebernommen", async () => {
  const a = await posterAbfrage({ title: "Avatar: The Last Airbender", category: "adultanim", jahr: "2005", regie: "Albert Kim" });
  assert.equal(a.unsicher, true);
  assert.equal(a.grund, "regie");
  assert.equal(a.runtimeMinutes, null);
  // Passt sie (auch nur einer der Schoepfer), bleibt alles wie oben.
  const b = await posterAbfrage({ title: "Avatar: The Last Airbender", category: "adultanim", jahr: "2006", regie: "Bryan Konietzko, Michael Dante DiMartino" });
  assert.equal(b.unsicher, undefined);
  assert.equal(b.year, 2005);
});

test("Quellen meinen verschiedene Werke: keine gemischten Angaben", async () => {
  // TVMaze kennt nur die Realserie, TMDB nur den Zeichentrick.
  const a = await posterAbfrage({ title: "Avatar: The Last Airbender", category: "kids" }, [
    ["api.tvmaze.com/search/shows", [TVMAZE_SUCHE[0]]],
    ["/search/tv", { results: [TMDB_SUCHE.results[1]] }],
    ["/3/tv/246?", TMDB_246],
  ]);
  assert.equal(a.unsicher, true);
  assert.equal(a.grund, "quellen");
  assert.equal(a.year, null);
  assert.equal(a.director, null);
});

test("Ein einzelner Treffer ohne Verwechslung bleibt wie bisher", async () => {
  // Eigene Kategorie: der Server haelt Antworten je Anfrage im Speicher.
  const a = await posterAbfrage({ title: "Avatar: The Last Airbender", category: "kids", jahr: "2005" }, [
    ["api.tvmaze.com/search/shows", [TVMAZE_SUCHE[1]]],
    ["/search/tv", { results: [TMDB_SUCHE.results[1]] }],
    ["/3/tv/246?", TMDB_246],
  ]);
  assert.equal(a.unsicher, undefined);
  assert.equal(a.year, 2005);
});

test("Angaben zu einer Kennung: genau dieses Werk, mit Art und Personen", async () => {
  const a = await posterAbfrage({ kennung: "tvmaze:555", tmdb: "tmdb:tv:246", category: "adultanim" }, [
    ["/shows/555/crew", [{ type: "Creator", person: { name: "Bryan Konietzko" } }]],
    ["/shows/555", TVMAZE_SUCHE[1].show],
    ["/3/tv/246?", TMDB_246],
  ]);
  assert.equal(a.year, 2005);
  assert.equal(a.animation, true);
  assert.equal(a.quellId, "tvmaze:555");
  assert.equal(a.tmdbId, "tmdb:tv:246");
  assert.equal(a.episodeCount, 61);
  assert.deepEqual(a.episodesPerSeason, [20, 20, 21]);
  assert.ok(a.personen.includes("Bryan Konietzko"));
  const b = await posterAbfrage({ kennung: "tmdb:tv:82452", category: "adultanim", pruefen: "1" });
  assert.equal(b.animation, false);
  assert.equal(b.year, 2024);
  const c = await posterAbfrage({ kennung: "nix", category: "movie" });
  assert.equal(c.error, "kennung ungültig.");
});

test("Titelsuche nennt die Art: Animation oder Realfilm", async () => {
  const { default: suche } = await import("../api/search.js");
  const r = await mitFetch([["api.tvmaze.com/search/shows", TVMAZE_SUCHE], ["/search/tv", TMDB_SUCHE]], async () => {
    const res = antwortObjekt();
    await suche({ query: { title: "Avatar", category: "adultanim" } }, res);
    return res.body.results;
  });
  assert.deepEqual(r.map((t) => [t.year, t.animation]), [[2024, false], [2005, true]]);
});

test("Regie in Originalschrift: lateinisch ueber die TMDB-Person", async () => {
  const a = await posterAbfrage({ title: "Shingeki no Kyojin", category: "series" }, [
    ["api.tvmaze.com/search/shows", []],
    ["/search/tv", { results: [{ id: 1429, name: "Shingeki no Kyojin", first_air_date: "2013-04-07", genre_ids: [16], poster_path: "/a.jpg" }] }],
    ["/3/tv/1429?", { name: "Attack on Titan", first_air_date: "2013-04-07", created_by: [{ id: 77, name: "諫山創", original_name: "諫山創" }], credits: { crew: [] } }],
    ["/3/person/77?", { also_known_as: ["いさやま はじめ", "Hajime Isayama"] }],
  ]);
  assert.equal(a.director, "Hajime Isayama");
  assert.equal(a.directorNativ, "諫山創");
});

test("Personenabgleich: Familienname entscheidet, nicht der Vorname", async () => {
  const { personenPassen } = await import("../api/poster.js");
  assert.equal(personenPassen("Bryan Konietzko, Michael Dante DiMartino", ["Albert Kim"]), false);
  assert.equal(personenPassen("Tetsurou Araki", ["Tetsuro Araki"]), true);
  assert.equal(personenPassen("Miyazaki Hayao", ["Hayao Miyazaki"]), true);
  assert.equal(personenPassen("Michael Bay", ["Michael Mann"]), false);
  assert.equal(personenPassen("諫山 創", ["諫山創"]), true);
});

/* ------------------------------------------------------------ Client */

const GEPRUEFT = [
  "antwortVerwendbar", "kennungenZumEintrag", "trefferKorrekturAenderung", "zuordnungAbweichungen",
  "kennungFuerDetails", "doppelteEintraege", "personenPassen", "trefferZeileText", "unsicherText",
];
const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
async function ladeApp() {
  const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-zuordnung-"));
  const datei = join(verzeichnis, "app.mjs");
  const projekt = new URL("../node_modules/", import.meta.url).href;
  const mitPfaden = code.replace(/from\s+"(react[^"]*)"/g, (_, n) => 'from "' + projekt + n + '/index.js"');
  await writeFile(datei, mitPfaden + "\nexport { " + GEPRUEFT.join(", ") + " };\n");
  return await import(pathToFileURL(datei).href);
}
const app = await ladeApp();

test("Client: unsichere oder zum Jahr unpassende Antworten bringen nichts", () => {
  const e = { releaseYear: 2005 };
  assert.equal(app.antwortVerwendbar(e, { unsicher: true, year: 2005 }), false);
  assert.equal(app.antwortVerwendbar(e, { year: 2024 }), false);
  assert.equal(app.antwortVerwendbar(e, { year: 2006 }), true);
  assert.equal(app.antwortVerwendbar({ releaseYear: null }, { year: 2024 }), true);
  assert.deepEqual(app.kennungenZumEintrag(e, { unsicher: true, quellId: "tvmaze:1" }), {});
  // Die Nachlade-Schleife schickt Jahr und Regie mit und prueft die Antwort.
  assert.match(QUELLE, /job\.entry\.releaseYear, job\.entry\.director\s*\)\)\s*\|\|\s*\{\}/);
  assert.match(QUELLE, /const gefunden = antwortVerwendbar\(job\.entry, antwort\) \? antwort : \{ angabenVersion: antwort\.angabenVersion \};/);
});

const AVATAR_EINTRAG = {
  id: "c1", category: "adultanim", title: "Avatar: The Last Airbender", releaseYear: 2005, director: "Albert Kim",
  values: { a: 9 }, personal: 9.5, watchCount: 30, firstWatchedAt: 123, createdAt: 456, elo: 1100,
  poster: "https://x/eigen.jpg", posterSource: "manual", runtimeMinutes: 440, episodeCount: 8,
  quellId: "tvmaze:43477", tmdbId: "tmdb:tv:82452", imdbId: "tt9018736", imdbRating: 6.9,
};
const WERK_246 = {
  quellId: "tvmaze:555", tmdbId: "tmdb:tv:246", imdbId: "tt0417299", year: 2005,
  director: "Michael Dante DiMartino, Bryan Konietzko", imdbRating: null, runtimeMinutes: 1403,
  episodeRuntime: 23, episodeCount: 61, episodesPerSeason: [20, 20, 21], url: "https://x/zeichentrick.jpg",
};

test("Treffer korrigieren: neue Angaben, Bewertung/Zaehler/Daten/eigenes Poster bleiben", () => {
  const a = app.trefferKorrekturAenderung(AVATAR_EINTRAG, "adultanim", WERK_246);
  assert.equal(a.releaseYear, 2005);
  assert.equal(a.director, "Michael Dante DiMartino, Bryan Konietzko");
  assert.equal(a.runtimeMinutes, 1403);
  assert.equal(a.episodeCount, 61);
  assert.equal(a.quellId, "tvmaze:555");
  assert.equal(a.tmdbId, "tmdb:tv:246");
  // Die Note des falschen Werks geht weg (eine andere IMDb-Kennung).
  assert.equal(a.imdbRating, null);
  for (const feld of ["values", "personal", "watchCount", "firstWatchedAt", "createdAt", "elo", "poster", "posterSource", "rangZahl"]) {
    assert.ok(!(feld in a), feld + " bleibt unberuehrt");
  }
  // Ein automatisch gefundenes Poster wird durch das des Werks ersetzt.
  const b = app.trefferKorrekturAenderung({ ...AVATAR_EINTRAG, posterSource: "auto" }, "adultanim", WERK_246);
  assert.equal(b.poster, "https://x/zeichentrick.jpg");
  // 30 Durchgaenge mal 1403 Minuten sind wieder 701,5 Stunden.
  assert.equal((30 * a.runtimeMinutes) / 60, 701.5);
});

test("Zuordnungen pruefen: Avatar faellt dreifach auf", () => {
  const gruende = app.zuordnungAbweichungen(AVATAR_EINTRAG, "adultanim", {
    year: 2024, director: "Albert Kim", personen: ["Albert Kim"], animation: false, episodeCount: 8,
  });
  assert.deepEqual(gruende.map((g) => g.code), ["jahr", "art"]);
  const mitRichtigenIds = app.zuordnungAbweichungen({ ...AVATAR_EINTRAG, quellId: "tvmaze:555" }, "adultanim", {
    year: 2005, director: "Michael Dante DiMartino, Bryan Konietzko", personen: ["Bryan Konietzko"], animation: true, episodeCount: 61,
  });
  assert.deepEqual(mitRichtigenIds.map((g) => g.code), ["regie", "folgen"]);
  // Passt alles, bleibt die Liste leer; Realfilm in Serien ist kein Fund.
  assert.deepEqual(app.zuordnungAbweichungen({ releaseYear: 2024, director: "Albert Kim" }, "series", { year: 2024, director: "Albert Kim", animation: false }), []);
  assert.equal(app.unsicherText("mehrdeutig"), "Mehrere Werke mit diesem Titel — keines eindeutig");
});

test("Kennung fuer die Abfrage: Quelle und TMDB", () => {
  assert.deepEqual(app.kennungFuerDetails({ quellId: "tvmaze:555", tmdbId: "tmdb:tv:246" }), { kennung: "tvmaze:555", tmdb: "tmdb:tv:246" });
  assert.deepEqual(app.kennungFuerDetails({ quellId: "tmdb:movie:5" }), { kennung: "tmdb:movie:5", tmdb: "tmdb:movie:5" });
  assert.equal(app.kennungFuerDetails({ title: "x" }), null);
  assert.equal(app.trefferZeileText({ year: 2005, animation: true, quellId: "tvmaze:555" }, "adultanim"), "2005 · Animation · TVMaze");
});

test("Doppelte: FROM zweimal in der Watchlist wird gefunden, nichts geloescht", () => {
  const liste = [
    { id: "s1", title: "FROM", releaseYear: 2022, watchlist: true },
    { id: "s2", title: "Dark", releaseYear: 2017, watchlist: true },
    { id: "s3", title: "From", releaseYear: 2022, watchlist: true },
    { id: "s4", title: "Dune", releaseYear: 1984, quellId: "tmdb:movie:841" },
    { id: "s5", title: "Dune", releaseYear: 2021, quellId: "tmdb:movie:438631" },
  ];
  const d = app.doppelteEintraege(liste);
  assert.deepEqual(d.map((g) => g.map((x) => x.id)), [["s1", "s3"]]);
  assert.equal(liste.length, 5);
});

test("Doppelte verhindern: Vormerken, Zurueck aus Abgebrochen, Import", () => {
  // Vormerken: Bestand und gerade laufende Anlagen.
  assert.match(QUELLE, /const schonDa = findeImBestand\(bestand, \{ title: name, year, \.\.\.rest \}, category\);/);
  assert.match(QUELLE, /laufendeAnlagen\.current\.has\(sperre\)/);
  assert.match(QUELLE, /laufendeAnlagen\.current\.delete\(sperre\)/);
  // Zurueck in die Watchlist: nicht, wenn der Titel wieder in der Sammlung steht.
  assert.match(QUELLE, /steht schon in der Sammlung — nicht verschoben\./);
  // Import: Vorhandenes wird uebersprungen und gezaehlt.
  assert.match(QUELLE, /const vorhanden = findeImBestand\(importBestand, \{ \.\.\.entry, year: entry\.releaseYear \}, catKey\);/);
  assert.match(QUELLE, /schon in der Sammlung und wurde/);
});

test("Abgebrochen leer: nennt die Aktion beim richtigen Namen", () => {
  assert.match(QUELLE, /gibt es dafür die Aktion „Abgebrochen“\./);
  assert.ok(!/Aktion „Abbrechen"/.test(QUELLE));
  assert.match(QUELLE, /className="banner-zeile"/);
});
