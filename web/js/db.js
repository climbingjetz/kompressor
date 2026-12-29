// Lokale Datenbank im Browser (IndexedDB) – funktioniert ohne Netz.
// Achtung: Alle Apps unter climbingjetz.github.io teilen sich den Speicher, deshalb eindeutige Namen.
export const TABELLEN = ["fuellungen", "wartungen", "flaschen", "einstellungen", "protokoll"];
const STORES = [...TABELLEN, "sicherungen"];

let offen;
function oeffnen() {
  offen ||= new Promise((res, rej) => {
    const r = indexedDB.open("kompressor-logbuch", 1);
    r.onupgradeneeded = () => STORES.forEach((s) => r.result.createObjectStore(s, { keyPath: "id" }));
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); offen = null; }; res(r.result); };
    r.onerror = () => { offen = null; rej(new Error("Lokaler Speicher nicht verfügbar: " + r.error?.message)); };
  });
  return offen;
}

/** Eine Transaktion über mehrere Tabellen: ganz oder gar nicht. fn(tx) darf nur auf IndexedDB-Anfragen warten. */
export async function transaktion(stores, modus, fn) {
  const db = await oeffnen();
  return new Promise((res, rej) => {
    const t = db.transaction(stores, modus);
    let ergebnis, fehler;
    const warte = (r) => new Promise((a, b) => { r.onsuccess = () => a(r.result); r.onerror = () => b(r.error); });
    const tx = {
      alle: (s) => warte(t.objectStore(s).getAll()),
      hole: (s, id) => warte(t.objectStore(s).get(id)),
      setze: (s, o) => warte(t.objectStore(s).put(o)),
      entferne: (s, id) => warte(t.objectStore(s).delete(id)),
    };
    t.oncomplete = () => res(ergebnis);
    t.onabort = t.onerror = () => rej(fehler || new Error("Speichern fehlgeschlagen: " + (t.error?.message || "unbekannt")));
    Promise.resolve(fn(tx)).then((e) => (ergebnis = e), (e) => { fehler = e; try { t.abort(); } catch { rej(e); } });
  });
}

export const lies = (fn, stores = TABELLEN) => transaktion(stores, "readonly", fn);
export const schreib = (fn, stores = TABELLEN) => transaktion(stores, "readwrite", fn);

/** Alle Tabellen auf einmal (auch gelöschte Einträge) */
export const alles = () => lies(async (tx) => {
  const listen = await Promise.all(TABELLEN.map((t) => tx.alle(t)));
  return Object.fromEntries(TABELLEN.map((t, i) => [t, listen[i]]));
});
