/**
 * GET /api/share — die Sammlung fuer die oeffentliche Nur-Lese-Ansicht
 * (/teilen/).
 *
 * Dieser Endpunkt kann nichts veraendern, auch nicht versehentlich:
 *
 *   1. Er beantwortet ausschliesslich GET (und HEAD). Alles andere
 *      bekommt 405, noch bevor die Datenbank angesprochen wird.
 *   2. Er ruft KEIN ensureReady() auf. Das legt Tabellen an und
 *      migriert Spalten — also Schreibzugriffe. Gibt es die Tabellen
 *      noch nicht, antwortet er mit einem Fehler statt sie anzulegen.
 *   3. Beide Abfragen laufen in einer Transaktion mit `readOnly: true`.
 *      Postgres selbst lehnt darin jedes INSERT, UPDATE, DELETE und
 *      jede Schemaaenderung ab — selbst wenn hier je eine solche
 *      Abfrage stuende.
 *   4. Ausgegeben wird nur, was die Ansicht braucht (siehe
 *      FREIGEGEBENE_FELDER), nicht der ganze Datensatz.
 *
 * Es gibt keine Anmeldung: wer den Link kennt, sieht die Sammlung.
 */
import { sql, rowToItem, rowToSeason, CATEGORIES, logFehler, fehlerBeschreibung } from "./_db.js";

/* Was die Teilen-Seite je Eintrag bekommt. Die Bewertungsfelder (values,
   personal, seasons, elo) sind dabei, weil die Endnote im Browser mit
   genau derselben Rechnung entsteht wie in der App — so kann sie nicht
   von der dort angezeigten abweichen. */
export const FREIGEGEBENE_FELDER = [
  "id", "category", "title", "poster",
  "releaseYear", "director", "runtimeMinutes", "episodeRuntime", "episodeCount",
  "values", "personal", "seasons", "elo",
  "watchlist", "amSchauen", "staffelNr", "folgeNr", "episodesPerSeason",
  "createdAt", "updatedAt",
  // Manuelle Reihenfolge bei Gleichstand — damit die Rangliste hier
  // genauso steht wie in der App.
  "reihenfolge",
];

/** Ein Eintrag, beschnitten auf die freigegebenen Felder. */
export function fuerTeilen(item) {
  const aus = {};
  for (const feld of FREIGEGEBENE_FELDER) {
    if (item[feld] !== undefined) aus[feld] = item[feld];
  }
  return aus;
}

/** Zeilen aus der Datenbank -> { movie: [...], series: [...], ... }. */
export function sammlungFuerTeilen(itemZeilen, staffelZeilen) {
  const kategorieJeEintrag = new Map(itemZeilen.map((r) => [r.id, r.category]));
  const staffeln = new Map();
  for (const r of staffelZeilen) {
    const kategorie = kategorieJeEintrag.get(r.item_id);
    if (!kategorie) continue;
    if (!staffeln.has(r.item_id)) staffeln.set(r.item_id, []);
    staffeln.get(r.item_id).push(rowToSeason(r, kategorie));
  }
  const gruppiert = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
  for (const r of itemZeilen) {
    if (!gruppiert[r.category]) continue;
    const item = rowToItem(r);
    item.seasons = staffeln.get(r.id) || [];
    gruppiert[r.category].push(fuerTeilen(item));
  }
  return gruppiert;
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).json({ error: "Diese Ansicht ist nur zum Lesen." });
  }
  try {
    const [itemZeilen, staffelZeilen] = await sql.transaction(
      [
        sql`SELECT * FROM media_items`,
        sql`SELECT * FROM seasons ORDER BY item_id, season_number`,
      ],
      { readOnly: true }
    );
    /* Kurz zwischenspeichern: ein oft geoeffneter Link soll nicht jedes
       Mal die Datenbank wecken. Eine Minute Verzug ist fuer Freunde
       ohne Belang. */
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    return res.status(200).json(sammlungFuerTeilen(itemZeilen, staffelZeilen));
  } catch (err) {
    logFehler("API-Fehler (/api/share GET)", err);
    return res.status(500).json({ error: "Die Sammlung konnte nicht geladen werden: " + fehlerBeschreibung(err) });
  }
}
