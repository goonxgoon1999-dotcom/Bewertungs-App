/**
 * Tests fuer zwei getrennte Aenderungen:
 *
 *   Teil 1 — "Adult Animation" heisst in der Anzeige "Cartoons".
 *     Schluessel, Farbe und Kriterien bleiben die von adultanim.
 *
 *   Teil 2 — die Liste "Abgebrochen".
 *     1. Eigene Tabelle, nur ergaenzend angelegt.
 *     2. Aus der Sammlung wandern ausschliesslich vorgemerkte Eintraege
 *        (watchlist = TRUE), in EINER Anweisung.
 *     3. "Zurueck in die Watchlist" legt einen vorgemerkten Eintrag an,
 *        ebenfalls in einer Anweisung.
 *     4. Die Sammlung (GET /api/items) und die Teilen-Ansicht lesen die
 *        Tabelle nicht.
 *     5. Suche/Duplikat-Erkennung, Zeilen, Liste und Backup im Client.
 *
 * Es gibt hier kein Postgres: der Treiber ist ersetzt (wie in
 * am-schauen-endpunkte.test.mjs), und geprueft wird, was an die
 * Datenbank ginge.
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

/* ------------------------------------------------------------ Server */

const STUB = `
export const anweisungen = [];
export const steuerung = { leer: false };

function fuegeZusammen(strings, werte) {
  let text = strings[0];
  for (let i = 0; i < werte.length; i++) text += "$" + (i + 1) + strings[i + 1];
  return text;
}

function antwort(text, werte) {
  if (steuerung.leer && /RETURNING/i.test(text)) return [];
  if (/INSERT INTO abgebrochen/i.test(text)) {
    return [{ id: "ab_1", category: "movie", title: "Titel", poster: "", abgebrochen_am: 5 }];
  }
  if (/INSERT INTO media_items/i.test(text)) {
    return [{ id: "movie_1", category: "movie", title: "Titel", poster: "", watchlist: true, created_at: 1, updated_at: 1 }];
  }
  if (/DELETE FROM abgebrochen/i.test(text)) return [{ id: werte[0] }];
  if (/FROM abgebrochen/i.test(text)) {
    return [{ id: "ab_2", category: "kids", title: "Alt", poster: "p", abgebrochen_am: 9 }];
  }
  return [];
}

export function neon() {
  const sql = (strings, ...werte) => {
    const text = fuegeZusammen(strings, werte);
    anweisungen.push({ text, werte });
    return Promise.resolve(antwort(text, werte));
  };
  sql.transaction = (queries) => Promise.all(queries);
  return sql;
}
`;

async function ladeApi() {
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-abgebrochen-api-"));
  const stubDatei = join(verzeichnis, "stub-treiber.mjs");
  await writeFile(stubDatei, STUB);
  const dbQuelle = await readFile(new URL("../api/_db.js", import.meta.url), "utf8");
  const dbDatei = join(verzeichnis, "_db.mjs");
  await writeFile(dbDatei, dbQuelle.replace(/from\s+"@neondatabase\/serverless"/, 'from "' + pathToFileURL(stubDatei).href + '"'));
  const quelle = await readFile(new URL("../api/items.js", import.meta.url), "utf8");
  const datei = join(verzeichnis, "items.mjs");
  await writeFile(datei, quelle.replace(/from\s+"\.\/_db\.js"/, 'from "' + pathToFileURL(dbDatei).href + '"'));
  const stub = await import(pathToFileURL(stubDatei).href);
  return { items: (await import(pathToFileURL(datei).href)).default, stub };
}

process.env.DATABASE_URL = process.env.DATABASE_URL || "postgres://stub/stub";

function antwortObjekt() {
  const res = {
    status_: 0, body: null, setHeader() {},
    status(code) { res.status_ = code; return res; },
    json(body) { res.body = body; return res; },
  };
  return res;
}

const api = await ladeApi();
const startAnweisungen = await (async () => {
  await api.items({ query: {}, body: {}, method: "GET" }, antwortObjekt());
  return [...api.stub.anweisungen];
})();

async function ruf(req, { leer = false } = {}) {
  api.stub.anweisungen.length = 0;
  api.stub.steuerung.leer = leer;
  const res = antwortObjekt();
  await api.items({ query: {}, body: {}, ...req }, res);
  api.stub.steuerung.leer = false;
  return { res, anweisungen: [...api.stub.anweisungen] };
}

test("DB: die Tabelle abgebrochen kommt nur ergaenzend dazu", () => {
  const zurTabelle = startAnweisungen.filter((a) => /abgebrochen/i.test(a.text));
  assert.match(zurTabelle[0].text, /^\s*CREATE TABLE IF NOT EXISTS abgebrochen \(/);
  // Danach nur noch ergaenzte Spalten (die festen Kennungen).
  for (const a of zurTabelle.slice(1)) assert.match(a.text, /^ALTER TABLE abgebrochen ADD COLUMN IF NOT EXISTS \w+ TEXT$/);
  for (const a of startAnweisungen) assert.ok(!/DROP TABLE|TRUNCATE|DELETE FROM/i.test(a.text), a.text.slice(0, 80));
});

test("GET /api/items liest die Tabelle abgebrochen nicht — Sammlung und alles Abgeleitete bleiben unberuehrt", async () => {
  const { anweisungen } = await ruf({ method: "GET" });
  assert.ok(anweisungen.length > 0);
  assert.ok(anweisungen.every((a) => !/abgebrochen/i.test(a.text)));
});

test("GET ?liste=abgebrochen liefert die Liste, neueste zuerst", async () => {
  const { res, anweisungen } = await ruf({ method: "GET", query: { liste: "abgebrochen" } });
  assert.equal(res.status_, 200);
  assert.deepEqual(res.body, { eintraege: [{ id: "ab_2", category: "kids", title: "Alt", poster: "p", abgebrochenAm: 9, quellId: null, tmdbId: null, imdbId: null }] });
  assert.match(anweisungen[0].text, /SELECT \* FROM abgebrochen ORDER BY abgebrochen_am DESC/);
});

test("Aus Watchlist/Am Schauen: eine Anweisung, die nur vorgemerkte Eintraege aus media_items nimmt", async () => {
  const { res, anweisungen } = await ruf({ method: "POST", query: { liste: "abgebrochen" }, body: { vonId: "movie_7" } });
  assert.equal(res.status_, 201);
  assert.equal(res.body.entfernt, "movie_7");
  assert.equal(anweisungen.length, 1, "alles in einer Anweisung");
  const t = anweisungen[0].text;
  assert.match(t, /DELETE FROM media_items WHERE id = \$1 AND watchlist = TRUE/);
  assert.match(t, /INSERT INTO abgebrochen \(id, category, title, poster, abgebrochen_am, quell_id, tmdb_id, imdb_id\)\s+SELECT [\s\S]* FROM weg/);
  assert.equal(anweisungen[0].werte[0], "movie_7");
});

test("Aus der Sammlung: nichts Vorgemerktes mit dieser ID (z. B. ein bewerteter Eintrag) -> 404", async () => {
  const { res } = await ruf({ method: "POST", query: { liste: "abgebrochen" }, body: { vonId: "bewertet_1" } }, { leer: true });
  assert.equal(res.status_, 404);
});

test("Neu aus der Suche: geprueft und nur in abgebrochen geschrieben", async () => {
  const schlecht = await ruf({ method: "POST", query: { liste: "abgebrochen" }, body: { category: "xyz", title: "A" } });
  assert.equal(schlecht.res.status_, 400);
  assert.equal(schlecht.anweisungen.length, 0);
  const leer = await ruf({ method: "POST", query: { liste: "abgebrochen" }, body: { category: "movie", title: "  " } });
  assert.equal(leer.res.status_, 400);

  const gut = await ruf({ method: "POST", query: { liste: "abgebrochen" }, body: { category: "adultanim", title: " Smiling Friends ", poster: "https://x/p.jpg", abgebrochenAm: 123 } });
  assert.equal(gut.res.status_, 201);
  assert.equal(gut.anweisungen.length, 1);
  assert.match(gut.anweisungen[0].text, /^\s*INSERT INTO abgebrochen/);
  assert.deepEqual(gut.anweisungen[0].werte.slice(1), ["adultanim", "Smiling Friends", "https://x/p.jpg", 123, null, null, null]);
});

test("Zurueck in die Watchlist: eine Anweisung, neuer vorgemerkter Eintrag ohne Bewertung", async () => {
  const { res, anweisungen } = await ruf({ method: "POST", query: { liste: "abgebrochen", aktion: "zurueck" }, body: { id: "ab_1" } });
  assert.equal(res.status_, 201);
  assert.equal(res.body.entfernt, "ab_1");
  assert.equal(res.body.eintrag.watchlist, true);
  assert.equal(res.body.eintrag.personal, null);
  assert.equal(anweisungen.length, 1);
  const t = anweisungen[0].text;
  assert.match(t, /DELETE FROM abgebrochen WHERE id = \$1/);
  assert.match(t, /INSERT INTO media_items \(id, category, title, poster, poster_source, watchlist, created_at, updated_at,\s+quell_id, tmdb_id, imdb_id\)/);
  assert.match(t, /TRUE,/);
  const nichtDa = await ruf({ method: "POST", query: { liste: "abgebrochen", aktion: "zurueck" }, body: { id: "weg" } }, { leer: true });
  assert.equal(nichtDa.res.status_, 404);
});

test("Endgueltig loeschen: nur aus abgebrochen", async () => {
  const { res, anweisungen } = await ruf({ method: "DELETE", query: { liste: "abgebrochen", id: "ab_1" } });
  assert.equal(res.status_, 200);
  assert.equal(anweisungen.length, 1);
  assert.match(anweisungen[0].text, /^DELETE FROM abgebrochen WHERE id = \$1 RETURNING id$/);
});

test("Teilen-Ansicht: /api/share liest abgebrochen nicht", async () => {
  const quelle = await readFile(new URL("../api/share.js", import.meta.url), "utf8");
  assert.ok(!/abgebrochen/i.test(quelle));
});

/* ------------------------------------------------------------ Client */

const GEPRUEFT = [
  "CATEGORIES", "accentFor", "criteriaFor",
  "abgebrochenGruppen", "abgebrochenTitel", "abgebrochenAusBackup", "duplikatText",
  "TrefferZeile", "WatchlistZeile", "AmSchauenZeile", "AbgebrochenListe", "watchlistMenuePunkte", "amSchauenMenuePunkte",
];
const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");

async function ladeLogik() {
  const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-abgebrochen-"));
  const datei = join(verzeichnis, "app.mjs");
  const projekt = new URL("../node_modules/", import.meta.url).href;
  const mitPfaden = code.replace(/from\s+"(react[^"]*)"/g, (_, name) => 'from "' + projekt + name + '/index.js"');
  await writeFile(datei, mitPfaden + "\nexport { " + GEPRUEFT.join(", ") + " };\n");
  return await import(pathToFileURL(datei).href);
}
const app = await ladeLogik();

test("Teil 1: adultanim heisst 'Cartoons' — Schluessel, Farbe und Kriterien unveraendert", () => {
  const c = app.CATEGORIES.find((k) => k.key === "adultanim");
  assert.equal(c.label, "Cartoons");
  assert.equal(c.singular, "Cartoon");
  assert.equal(app.accentFor("adultanim"), "#4A7FC1");
  assert.deepEqual(app.criteriaFor("adultanim").map((k) => [k.label, k.weight]), [
    ["Story & Charaktere", 0.6],
    ["Synchronstimme & Animation", 0.4],
  ]);
  assert.ok(!app.CATEGORIES.some((k) => k.label === "Adult Animation" || k.singular === "Adult Animation"));
});

test("Teil 1: die Begruendung der Empfehlungen sagt 'Cartoons'", async () => {
  const quelle = await readFile(new URL("../api/recommendations.js", import.meta.url), "utf8");
  assert.match(quelle, /adultanim: "Cartoons",/);
});

test("Abgebrochen: nach Kategorie gruppiert (Reihenfolge der Kategorien), neueste zuerst", () => {
  const g = app.abgebrochenGruppen([
    { id: "1", category: "game", title: "G", abgebrochenAm: 1 },
    { id: "2", category: "movie", title: "alt", abgebrochenAm: 10 },
    { id: "3", category: "movie", title: "neu", abgebrochenAm: 20 },
  ]);
  assert.deepEqual(g.map((x) => [x.kategorie.key, x.eintraege.map((e) => e.id)]), [["movie", ["3", "2"]], ["game", ["1"]]]);
  assert.deepEqual(app.abgebrochenGruppen(undefined), []);
  assert.equal(app.abgebrochenTitel(3), "Abgebrochen (3)");
});

test("Backup: aelteres Backup ohne Feld -> leere Liste; Unsinn faellt heraus", () => {
  assert.deepEqual(app.abgebrochenAusBackup({ data: {} }), []);
  assert.deepEqual(app.abgebrochenAusBackup(null), []);
  assert.deepEqual(
    app.abgebrochenAusBackup({ abgebrochen: [
      { category: "movie", title: " A ", poster: "p", abgebrochenAm: 5 },
      { category: "nix", title: "B" },
      { category: "kids", title: "" },
      { category: "kids", title: "C", abgebrochenAm: "gestern" },
    ] }),
    [
      { category: "movie", title: "A", poster: "p", abgebrochenAm: 5 },
      { category: "kids", title: "C", poster: "", abgebrochenAm: undefined },
    ]
  );
  // Der Export schreibt das Feld, der Import liest es.
  assert.match(QUELLE, /abgebrochen: abgebrochen\.map\(\(e\) => \(\{/);
  assert.match(QUELLE, /const abgebrochenImport = abgebrochenAusBackup\(parsed\);/);
});

test("Duplikat-Erkennung: ein abgebrochener Titel heisst 'bereits abgebrochen'", () => {
  const text = app.duplikatText(
    { treffer: { title: "Rick and Morty", abgebrochen: true }, kandidat: { title: "Rick and Morty" } },
    "Cartoon", "adultanim"
  );
  assert.match(text, /„Rick and Morty“ hast du bereits abgebrochen \(Cartoon\)\./);
  // Sammlung und Abgebrochenes fliessen in die bekannten Titel (Empfehlungen, Suche).
  assert.match(QUELLE, /\.\.\.abgebrochen\.filter\(\(e\) => e\.category === category\)\.map\(\(e\) => titelSchluessel\(e\.title\)\)/);
  assert.match(QUELLE, /map\.set\(key, \{ id: e\.id, title: e\.title, abgebrochen: true \}\)/);
});

const html = (el) => renderToStaticMarkup(el);

test("Suche: dritte, dezente Option 'Abgebrochen' neben '+ Watchlist' und 'Bewerten'", () => {
  const t = { title: "Gravity Falls", year: 2012, poster: "" };
  const mit = html(createElement(app.TrefferZeile, { treffer: t, vorgemerkt: false, onWatchlist() {}, onBewerten() {}, onAbgebrochen() {} }));
  assert.ok(mit.includes("+ Watchlist") && mit.includes("Bewerten") && mit.includes(">Abgebrochen<"));
  const ohne = html(createElement(app.TrefferZeile, { treffer: t, vorgemerkt: false, onWatchlist() {}, onBewerten() {} }));
  assert.ok(!ohne.includes(">Abgebrochen<"));
  const abgelegt = html(createElement(app.TrefferZeile, { treffer: t, vorgemerkt: false, abgelegt: true, onWatchlist() {}, onBewerten() {}, onAbgebrochen() {} }));
  assert.ok(abgelegt.includes("✓ abgebrochen") && !abgelegt.includes("+ Watchlist"));
});

test("Watchlist- und Am-Schauen-Zeile: 'Abgebrochen' nur an vorgemerkten Eintraegen", () => {
  const vorgemerkt = { id: "a", category: "series", title: "X", watchlist: true, amSchauen: true, seasons: [] };
  const bewertet = { ...vorgemerkt, watchlist: false, personal: 8 };
  /* "Abgebrochen" steht im Menue "···" der Zeile (D). */
  const wl = html(createElement(app.WatchlistZeile, { eintrag: vorgemerkt, merkliste: "Watchlist", amSchauenLabelText: "Am Schauen", onAbbrechen() {} }));
  assert.ok(wl.includes('aria-label="X: weitere Aktionen"'));
  assert.deepEqual(app.watchlistMenuePunkte({ merkliste: "Watchlist", mitAbbrechen: true }).map((p) => p.label), ["Abgebrochen", "Aus der Watchlist entfernen"]);
  assert.deepEqual(app.watchlistMenuePunkte({ merkliste: "Watchlist", mitAbbrechen: false }).map((p) => p.label), ["Aus der Watchlist entfernen"]);
  assert.deepEqual(app.amSchauenMenuePunkte({ ausLabel: "Am Schauen", mitAbbrechen: true }).map((p) => p.label), ["Abgebrochen", "Am Schauen beenden"]);
  // Nur vorgemerkte Zeilen geben "Abgebrochen" ins Menue; ein bewerteter Rewatch nicht.
  assert.match(QUELLE, /punkte=\{amSchauenMenuePunkte\(\{ ausLabel, mitAbbrechen: !!onAbbrechen && istVorgemerkt\(eintrag\) \}\)\}/);
  const schauenBewertet = html(createElement(app.AmSchauenZeile, { eintrag: bewertet, akzent: "#fff", ausLabel: "Am Schauen", onAbbrechen() {} }));
  assert.ok(!schauenBewertet.includes(">Abgebrochen<"), "ein bewerteter Rewatch wandert nicht nach Abgebrochen");
});

test("Liste: leerer Zustand und gruppierte, gedaempfte Zeilen mit beiden Aktionen", () => {
  const leer = html(createElement(app.AbgebrochenListe, { eintraege: [], onZurueck() {}, onLoeschen() {} }));
  assert.ok(leer.includes("Noch nichts abgebrochen."));
  const voll = html(createElement(app.AbgebrochenListe, {
    eintraege: [
      { id: "1", category: "adultanim", title: "BoJack Horseman", poster: "", abgebrochenAm: Date.UTC(2026, 2, 14, 12) },
      { id: "2", category: "game", title: "Spiel", poster: "", abgebrochenAm: 1 },
    ],
    onZurueck() {}, onLoeschen() {},
  }));
  assert.ok(voll.includes("CARTOONS · 1") && voll.includes("SPIELE · 1"));
  assert.ok(voll.includes("BoJack Horseman") && voll.includes("abgebrochen 14.03.2026"));
  assert.ok(voll.includes("Zurück in die Watchlist") && voll.includes("Zurück in den Backlog"));
  assert.ok(voll.includes("Endgültig löschen"));
  assert.match(voll, /filter:grayscale\(0\.7\) brightness\(0\.6\)/);
  assert.ok(!/Platz|score|\d\.\d\d</.test(voll.replace(/14\.03\.2026/g, "")), "kein Rang, keine Note");
});
