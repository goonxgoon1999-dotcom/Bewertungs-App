/**
 * Tests fuer die manuelle Reihenfolge bei Gleichstand in der Rangliste.
 *
 * Die Zusagen:
 *
 *   1. Ohne gespeicherte Position bleibt die Reihenfolge exakt wie
 *      bisher.
 *   2. Gleichstand heisst im Zahlenmodus: dieselbe angezeigte Endnote
 *      (2 Nachkommastellen); im Sternemodus: derselbe angezeigte
 *      Sternewert (sterneAusNote).
 *   3. Verschoben wird nur innerhalb einer Gruppe — nie steht ein Titel
 *      mit niedrigerem Wert ueber einem mit hoeherem.
 *   4. Zahlen- und Sternemodus haben getrennte Positionen.
 *   5. Passt der gespeicherte Gruppenwert nicht mehr, zaehlt die
 *      Position nicht; der Titel steht hinter denen mit gueltiger.
 *   6. Der Server schreibt dabei nur die rang_*-Spalten, die Teilen-
 *      Ansicht liest dieselbe Reihenfolge mit.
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

import { rowToItem, reihenfolgeFehler, MAX_REIHENFOLGE_IDS } from "../api/_db.js";
import { sammlungFuerTeilen, FREIGEGEBENE_FELDER } from "../api/share.js";

const GEPRUEFT = [
  "gleichstandsWert",
  "gleichstandsGruppen",
  "manuelleReihenfolge",
  "verschobeneIds",
  "reihenfolgeNormalisiert",
  "sterneAusNote",
  "sortiereListe",
  "teilenListen",
];

const QUELLE = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const ITEMS_QUELLE = await readFile(new URL("../api/items.js", import.meta.url), "utf8");
const DB_QUELLE = await readFile(new URL("../api/_db.js", import.meta.url), "utf8");

async function ladeLogik() {
  const { code } = await transform(QUELLE, { loader: "jsx", format: "esm" });
  const verzeichnis = await mkdtemp(join(tmpdir(), "bewertungsapp-gleichstand-"));
  const datei = join(verzeichnis, "gleichstand.mjs");
  const projekt = new URL("../node_modules/", import.meta.url).href;
  const mitPfaden = code.replace(
    /from\s+"(react[^"]*)"/g,
    (_, name) => 'from "' + projekt + name + '/index.js"'
  );
  await writeFile(datei, mitPfaden + "\nexport { " + GEPRUEFT.join(", ") + " };\n");
  return await import(pathToFileURL(datei).href);
}

const app = await ladeLogik();

/* Ein Eintrag mit fertiger Endnote — wie ihn die Rangliste sieht. */
function e(id, score, reihenfolge) {
  return { id, title: id, score, reihenfolge: reihenfolge || { zahl: null, sterne: null } };
}
const ids = (liste) => liste.map((f) => f.id);
const nachNote = (liste) => app.sortiereListe(liste, "score-desc");

/* Kleiner, fester Zufallsgenerator — wiederholbare Laeufe. */
function zufall(seed) {
  let x = seed >>> 0;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}

test("ohne gespeicherte Position bleibt die Reihenfolge exakt wie bisher (beide Modi)", () => {
  const r = zufall(7);
  for (let lauf = 0; lauf < 300; lauf++) {
    const liste = nachNote(
      Array.from({ length: 30 }, (_, i) => e("t" + i, r() < 0.1 ? null : Math.round(r() * 40) / 4 + (r() < 0.2 ? 0.3 : 0)))
    );
    assert.deepEqual(ids(app.manuelleReihenfolge(liste, false)), ids(liste));
    assert.deepEqual(ids(app.manuelleReihenfolge(liste, true)), ids(liste));
  }
});

test("Zahlenmodus: Gleichstand = gleiche Endnote auf 2 Nachkommastellen", () => {
  assert.equal(app.gleichstandsWert(8.55, false), 8.55);
  assert.equal(app.gleichstandsWert(8.554, false), 8.55);
  assert.equal(app.gleichstandsWert(10.4, false), 10); // begrenzt wie die Anzeige
  assert.equal(app.gleichstandsWert(null, false), null);

  const liste = nachNote([e("a", 9), e("b", 8.55), e("c", 8.551), e("d", 8.5)]);
  assert.deepEqual(app.gleichstandsGruppen(liste, false), [{ start: 1, ende: 2, wert: 8.55 }]);
});

test("Sternemodus: Gleichstand = gleicher angezeigter Sternewert (dieselbe Rundung wie die Anzeige)", () => {
  for (const s of [8.5, 8.6, 9.2, 9.49]) {
    assert.equal(app.gleichstandsWert(s, true), app.sterneAusNote(s));
    assert.equal(app.gleichstandsWert(s, true), 4.5);
  }
  assert.equal(app.gleichstandsWert(8.4, true), 4);
  const liste = nachNote([e("a", 9.6), e("b", 9.2), e("c", 8.6), e("d", 8.4)]);
  assert.deepEqual(app.gleichstandsGruppen(liste, true), [{ start: 1, ende: 2, wert: 4.5 }]);
  assert.deepEqual(app.gleichstandsGruppen(liste, false), []);
});

test("gespeicherte Position ordnet die Gruppe um, der Rest bleibt stehen", () => {
  const liste = nachNote([
    e("oben", 9.1),
    e("x", 8.55, { zahl: { pos: 2, gruppe: 8.55 }, sterne: null }),
    e("y", 8.55, { zahl: { pos: 0, gruppe: 8.55 }, sterne: null }),
    e("z", 8.55, { zahl: { pos: 1, gruppe: 8.55 }, sterne: null }),
    e("unten", 7),
  ]);
  assert.deepEqual(ids(app.manuelleReihenfolge(liste, false)), ["oben", "y", "z", "x", "unten"]);
});

test("Modus-Trennung: Zahlen-Positionen wirken nicht im Sternemodus und umgekehrt", () => {
  const liste = nachNote([
    e("a", 8.55, { zahl: { pos: 1, gruppe: 8.55 }, sterne: { pos: 0, gruppe: 4.5 } }),
    e("b", 8.55, { zahl: { pos: 0, gruppe: 8.55 }, sterne: { pos: 1, gruppe: 4.5 } }),
  ]);
  assert.deepEqual(ids(app.manuelleReihenfolge(liste, false)), ["b", "a"]);
  assert.deepEqual(ids(app.manuelleReihenfolge(liste, true)), ["a", "b"]);

  // Nur eine Zahlen-Position: der Sternemodus bleibt bei der bisherigen Reihenfolge.
  const nurZahl = nachNote([
    e("p", 8.6),
    e("q", 8.6, { zahl: { pos: 0, gruppe: 8.6 }, sterne: null }),
  ]);
  nurZahl[0].reihenfolge = { zahl: { pos: 1, gruppe: 8.6 }, sterne: null };
  assert.deepEqual(ids(app.manuelleReihenfolge(nurZahl, false)), ["q", "p"]);
  assert.deepEqual(ids(app.manuelleReihenfolge(nurZahl, true)), ["p", "q"]);
});

test("Sternemodus: groessere Gruppe ueber verschiedene Endnoten, eigene Positionen", () => {
  const liste = nachNote([
    e("hoch", 9.4, { zahl: null, sterne: { pos: 2, gruppe: 4.5 } }),
    e("mitte", 9.0, { zahl: null, sterne: { pos: 0, gruppe: 4.5 } }),
    e("tief", 8.6, { zahl: null, sterne: { pos: 1, gruppe: 4.5 } }),
    e("vier", 8.4, { zahl: null, sterne: { pos: 0, gruppe: 4 } }),
  ]);
  assert.deepEqual(ids(app.manuelleReihenfolge(liste, true)), ["mitte", "tief", "hoch", "vier"]);
  // Im Zahlenmodus sind das drei verschiedene Noten — nichts bewegt sich.
  assert.deepEqual(ids(app.manuelleReihenfolge(liste, false)), ["hoch", "mitte", "tief", "vier"]);
});

test("Gruppengrenze: 4 Sterne rutschen nie ueber 5 Sterne, egal welche Position gespeichert ist", () => {
  const liste = nachNote([
    e("fuenf", 9.6, { zahl: { pos: 9, gruppe: 9.6 }, sterne: { pos: 9, gruppe: 5 } }),
    // Alte Position aus einer Zeit, als der Titel auch 5 Sterne hatte:
    e("vier", 8.1, { zahl: { pos: 0, gruppe: 9.6 }, sterne: { pos: 0, gruppe: 5 } }),
  ]);
  assert.deepEqual(ids(app.manuelleReihenfolge(liste, true)), ["fuenf", "vier"]);
  assert.deepEqual(ids(app.manuelleReihenfolge(liste, false)), ["fuenf", "vier"]);
});

test("Zufall: nach der Umsortierung faellt der Gruppenwert nie an (beide Modi), und es fehlt kein Titel", () => {
  const r = zufall(42);
  for (let lauf = 0; lauf < 500; lauf++) {
    const roh = Array.from({ length: 25 }, (_, i) => {
      const score = r() < 0.08 ? null : Math.round((5 + r() * 5) * 20) / 20;
      const pos = () => (r() < 0.6 ? { pos: Math.floor(r() * 30), gruppe: Math.round(r() * 20) / 2 } : null);
      return e("t" + i, score, { zahl: pos(), sterne: pos() });
    });
    // Ein Teil bekommt passende Gruppenwerte, damit Positionen wirklich greifen.
    for (const f of roh) {
      if (typeof f.score === "number" && r() < 0.5) {
        f.reihenfolge.zahl = { pos: Math.floor(r() * 30), gruppe: app.gleichstandsWert(f.score, false) };
        f.reihenfolge.sterne = { pos: Math.floor(r() * 30), gruppe: app.gleichstandsWert(f.score, true) };
      }
    }
    const liste = nachNote(roh);
    for (const sterne of [false, true]) {
      const aus = app.manuelleReihenfolge(liste, sterne);
      assert.deepEqual([...ids(aus)].sort(), [...ids(liste)].sort());
      const werte = aus.map((f) => app.gleichstandsWert(f.score, sterne));
      for (let k = 1; k < werte.length; k++) {
        if (werte[k] === null) continue;
        assert.ok(werte[k - 1] !== null && werte[k - 1] >= werte[k], `Lauf ${lauf}: ${werte[k - 1]} vor ${werte[k]}`);
      }
      // Ausserhalb der Gruppen steht jeder Titel auf seinem alten Platz.
      const inGruppe = new Set();
      for (const g of app.gleichstandsGruppen(liste, sterne)) for (let k = g.start; k <= g.ende; k++) inGruppe.add(k);
      liste.forEach((f, k) => { if (!inGruppe.has(k)) assert.equal(aus[k].id, f.id); });
    }
  }
});

test("geaenderte Bewertung: veraltete Position zaehlt nicht, der Titel steht hinter denen mit gueltiger", () => {
  const liste = nachNote([
    e("a", 8.55, { zahl: { pos: 0, gruppe: 8.55 }, sterne: null }),
    e("neu", 8.55, { zahl: { pos: 0, gruppe: 7.2 }, sterne: null }), // Position stammt aus Gruppe 7.20
    e("b", 8.55, { zahl: { pos: 1, gruppe: 8.55 }, sterne: null }),
  ]);
  assert.deepEqual(ids(app.manuelleReihenfolge(liste, false)), ["a", "b", "neu"]);
});

test("unbewertete Titel bilden keine Gruppe und bleiben am Ende", () => {
  const liste = nachNote([e("u1", null), e("a", 8), e("u2", null), e("b", 8)]);
  assert.deepEqual(app.gleichstandsGruppen(liste, false), [{ start: 0, ende: 1, wert: 8 }]);
  assert.deepEqual(ids(app.manuelleReihenfolge(liste, false)).slice(2), ["u1", "u2"]);
});

test("verschobeneIds verschiebt genau einen Titel", () => {
  assert.deepEqual(app.verschobeneIds(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(app.verschobeneIds(["a", "b", "c", "d"], 3, 1), ["a", "d", "b", "c"]);
  assert.deepEqual(app.verschobeneIds(["a", "b"], 1, 1), ["a", "b"]);
});

test("reihenfolgeNormalisiert: fehlende oder kaputte Angaben werden null", () => {
  assert.deepEqual(app.reihenfolgeNormalisiert(undefined), { zahl: null, sterne: null });
  assert.deepEqual(
    app.reihenfolgeNormalisiert({ zahl: { pos: 2, gruppe: 8.55 }, sterne: { pos: "x", gruppe: 4 } }),
    { zahl: { pos: 2, gruppe: 8.55 }, sterne: null }
  );
});

test("Rangliste der App: manuelle Reihenfolge nur bei Standard-Sortierung; Statistik/Duelle unberuehrt", () => {
  // Angewendet wird sie in der angezeigten Liste, in der Teilen-Ansicht und
  // auf den Startseiten der Layouts (topDerKategorie) — sonst nirgends.
  const aufrufe = QUELLE.match(/manuelleReihenfolge\(/g) || [];
  assert.equal(aufrufe.length, 4, "Definition + Rangliste + Teilen + Startseiten");
  assert.match(QUELLE, /return manuelleReihenfolge\(sortiereListe\(liste \|\| \[\], DEFAULT_FILTER\.sort\), sterne\)\.slice\(0, n\);/);
  assert.match(QUELLE, /filterState\.sort === DEFAULT_FILTER\.sort \? manuelleReihenfolge\(sortiert, sterneAnzeige\) : sortiert/);
  // rankedByCategory (Statistik, Top-10 gesamt, Minispiele, Export) sortiert weiter nur nach Note.
  const ranked = QUELLE.slice(QUELLE.indexOf("const rankedByCategory = useMemo"), QUELLE.indexOf("const watchlistByCategory"));
  assert.ok(!ranked.includes("manuelleReihenfolge"));
  // Ziehen nur ohne Suche, Filter, andere Sortierung und Cache.
  assert.match(QUELLE, /const ziehenMoeglich =\s*loaded && !zeigtCache && !search\.trim\(\) && !isFilterActive && !isSortActive;/);
});

test("Bedienung: 400 ms langer Druck, 8 px Toleranz, Pointer Events", () => {
  assert.match(QUELLE, /const LANG_DRUECKEN_MS = 400;/);
  assert.match(QUELLE, /const LANG_DRUECKEN_TOLERANZ = 8;/);
  assert.match(QUELLE, /props\.onPointerDown = /);
  assert.match(QUELLE, /addEventListener\("touchmove", beiBewegung, \{ passive: false \}\)/);
});

test("Finger ueber Touch Events: ein pointercancel (Chrome auf Android) bricht den Druck nicht ab", () => {
  // Touch-Pointer werden im Pointer-Weg uebergangen ...
  assert.match(QUELLE, /props\.onPointerDown = \(e\) => \{\s*if \(e\.pointerType === "touch"\) return;/);
  // ... der Finger laeuft ueber touchstart/touchmove/touchend, touchmove nicht passiv.
  assert.match(QUELLE, /props\.onTouchStart = /);
  assert.match(QUELLE, /addEventListener\("touchmove", stabil\.current\.fingerBewegen, \{ passive: false \}\)/);
  assert.match(QUELLE, /addEventListener\("touchend", stabil\.current\.fingerLoslassen\)/);
  // pointercancel wirkt nur auf einen Maus-/Stift-Druck.
  assert.match(QUELLE, /if \(!d \|\| \(e && \(d\.art !== "pointer" \|\| e\.pointerId !== d\.pointerId\)\)\) return;/);
});

test("Teilen-Ansicht zeigt dieselbe Reihenfolge, je nach Anzeigeart", () => {
  const eintraege = [
    { id: "a", category: "movie", title: "A", values: { story: 8, charaktere: 8, schauspiel: 8, inszenierung: 8, sound: 8 }, personal: 8, seasons: [], reihenfolge: { zahl: { pos: 1, gruppe: 8 }, sterne: { pos: 0, gruppe: 4 } } },
    { id: "b", category: "movie", title: "B", values: { story: 8, charaktere: 8, schauspiel: 8, inszenierung: 8, sound: 8 }, personal: 8, seasons: [], reihenfolge: { zahl: { pos: 0, gruppe: 8 }, sterne: { pos: 1, gruppe: 4 } } },
  ];
  assert.deepEqual(ids(app.teilenListen(eintraege, false).bewertet), ["b", "a"]);
  assert.deepEqual(ids(app.teilenListen(eintraege, true).bewertet), ["a", "b"]);
  assert.ok(FREIGEGEBENE_FELDER.includes("reihenfolge"));
});

test("Server: rowToItem liefert die Reihenfolge, ohne Spalten null", () => {
  const basis = { id: "x", category: "movie", title: "X", created_at: 1, updated_at: 1 };
  assert.deepEqual(rowToItem(basis).reihenfolge, { zahl: null, sterne: null });
  const mit = rowToItem({ ...basis, rang_zahl: 3, rang_zahl_gruppe: 8.55, rang_sterne: null, rang_sterne_gruppe: 4.5 });
  assert.deepEqual(mit.reihenfolge, { zahl: { pos: 3, gruppe: 8.55 }, sterne: null });
  const geteilt = sammlungFuerTeilen([{ ...basis, rang_sterne: 1, rang_sterne_gruppe: 4.5 }], []);
  assert.deepEqual(geteilt.movie[0].reihenfolge, { zahl: null, sterne: { pos: 1, gruppe: 4.5 } });
});

test("Server: Pruefung der Anfrage", () => {
  assert.deepEqual(reihenfolgeFehler({ modus: "zahl", gruppe: 8.55, ids: ["a", "b"] }), []);
  assert.deepEqual(reihenfolgeFehler({ modus: "sterne", gruppe: 4.5, ids: ["a", "b", "c"] }), []);
  assert.ok(reihenfolgeFehler({ modus: "elo", gruppe: 8, ids: ["a", "b"] }).length);
  assert.ok(reihenfolgeFehler({ modus: "zahl", gruppe: NaN, ids: ["a", "b"] }).length);
  assert.ok(reihenfolgeFehler({ modus: "zahl", gruppe: 8, ids: ["a"] }).length);
  assert.ok(reihenfolgeFehler({ modus: "zahl", gruppe: 8, ids: ["a", "a"] }).length);
  assert.ok(reihenfolgeFehler({ modus: "zahl", gruppe: 8, ids: ["a", 5] }).length);
  assert.ok(reihenfolgeFehler({ modus: "zahl", gruppe: 8, ids: Array.from({ length: MAX_REIHENFOLGE_IDS + 1 }, (_, i) => "i" + i) }).length);
  assert.ok(reihenfolgeFehler(null).length);
});

test("Server: nur ergaenzende Migration, und das Speichern schreibt ausschliesslich rang_*-Spalten", () => {
  const ensure = DB_QUELLE.slice(DB_QUELLE.indexOf("async function ensureManuelleReihenfolge"), DB_QUELLE.indexOf("export const REIHENFOLGE_MODI"));
  const befehle = ensure.match(/sql`[^`]*`/g);
  assert.equal(befehle.length, 4);
  for (const b of befehle) assert.match(b, /^sql`ALTER TABLE media_items ADD COLUMN IF NOT EXISTS rang_(zahl|sterne)(_gruppe)? (INTEGER|DOUBLE PRECISION)`$/);
  assert.match(DB_QUELLE, /await ensureManuelleReihenfolge\(\);/);

  const speichern = ITEMS_QUELLE.slice(ITEMS_QUELLE.indexOf("async function reihenfolgeSpeichern"), ITEMS_QUELLE.indexOf("/** GET /api/items"));
  const updates = speichern.match(/UPDATE media_items[\s\S]*?RETURNING/g);
  assert.equal(updates.length, 2);
  for (const u of updates) {
    const gesetzt = u.match(/SET([\s\S]*?)FROM/)[1];
    const spalten = [...gesetzt.matchAll(/(\w+)\s*=/g)].map((m) => m[1]);
    assert.ok(spalten.length === 2 && spalten.every((s) => /^rang_(zahl|sterne)(_gruppe)?$/.test(s)), spalten.join(","));
  }
  assert.ok(!/DELETE|INSERT|updated_at|elo|personal/.test(speichern.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")));
  // Der Weg ist nur mit `reihenfolge` im Rumpf erreichbar; sonst bleibt PATCH das bisherige Bearbeiten.
  assert.match(ITEMS_QUELLE, /if \(req\.method === "PATCH" && req\.body && req\.body\.reihenfolge\) \{\s*return await reihenfolgeSpeichern\(req, res\);\s*\}\s*if \(req\.method === "PUT" \|\| req\.method === "PATCH"\) return await update\(req, res\);/);
});
