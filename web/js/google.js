// Google-Anmeldung und Ablage in Google Drive – gleiche Technik wie bei der Burgen-Erfassung.
// Die Schlüssel "google.*" sind absichtlich dieselben: Beide Apps liegen unter derselben Adresse und teilen sich Client-ID und Anmeldung.
// Berechtigung "drive.file": Die App sieht nur Dateien, die sie (bzw. die Burgen-App mit derselben Client-ID) selbst angelegt hat.
//
//   Kompressor-Logbuch/
//   ├── Kompressor-DB     (Google-Tabelle: Füllungen, Wartungen, Flaschen, Einstellungen, Protokoll, Meta)
//   └── Sicherungen/      kompressor_2026-12-29_073000.json …
import { BLAETTER, zuZeilen, ausZeilen } from "./modell.js";

const SCOPE = "https://www.googleapis.com/auth/drive.file";
const DRIVE = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const FOLDER = "application/vnd.google-apps.folder";
const ALLE_BLAETTER = [...Object.values(BLAETTER), "Meta"];

export const getClientId = () => localStorage.getItem("google.clientId") || "";
export const setClientId = (id) => localStorage.setItem("google.clientId", id.trim());

export class AnmeldungNoetig extends Error { constructor() { super("Die Google-Anmeldung ist abgelaufen."); this.anmeldung = true; } }
export class NetzFehler extends Error { constructor(m) { super(m); this.netz = true; } }
class ApiFehler extends Error { constructor(status, m) { super(m); this.status = status; } }

// ---------- Anmeldung ----------
let gis;
export function ladeGoogle() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gis ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.onload = res;
    s.onerror = () => { gis = null; rej(new NetzFehler("Google-Anmeldung konnte nicht geladen werden. Bist du online?")); };
    document.head.appendChild(s);
  });
  return gis;
}

// Immer frisch lesen: Die Burgen-App kann das Token inzwischen erneuert haben
function token() {
  try {
    const t = JSON.parse(localStorage.getItem("google.token") || "null");
    return t && Date.now() < t.ablauf ? t.token : null;
  } catch { return null; }
}

/** Öffnet das Google-Fenster – nur nach einem Klick aufrufen */
export async function anmelden() {
  await ladeGoogle();
  if (!getClientId()) throw new Error("Es ist noch keine Google-Client-ID hinterlegt.");
  return new Promise((res, rej) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: getClientId(), scope: SCOPE, login_hint: localStorage.getItem("google.email") || undefined,
      callback: (r) => {
        if (r.error) return rej(new Error(r.error_description || r.error));
        localStorage.setItem("google.token", JSON.stringify({ token: r.access_token, ablauf: Date.now() + (Number(r.expires_in || 3600) - 120) * 1000 }));
        localStorage.setItem("google.verbunden", "1");
        res(r.access_token);
      },
      error_callback: (e) => rej(new Error(e?.type === "popup_closed" ? "Das Anmeldefenster wurde geschlossen."
        : e?.type === "popup_failed_to_open" ? "Das Anmeldefenster wurde blockiert. Bitte Popups für diese Seite erlauben." : e?.message || "Anmeldung fehlgeschlagen.")),
    }).requestAccessToken({ prompt: localStorage.getItem("google.verbunden") === "1" ? "" : "consent" });
  });
}

let interaktiv = false;
export const setInteraktiv = (v) => (interaktiv = v);
async function holeToken() {
  const t = token();
  if (t) return t;
  if (!interaktiv) throw new AnmeldungNoetig();
  return anmelden();
}

// ---------- Anfragen ----------
async function api(url, opts = {}, erneut = true) {
  const t = await holeToken();
  let r;
  try {
    r = await fetch(url, { ...opts, signal: AbortSignal.timeout(60000), headers: { Authorization: `Bearer ${t}`, ...opts.headers } });
  } catch (e) {
    throw new NetzFehler(e.name === "TimeoutError" ? "Zeitüberschreitung, das Netz ist zu langsam." : "Keine Verbindung zu Google.");
  }
  if (r.status === 401) {
    localStorage.removeItem("google.token");
    if (erneut && interaktiv) return api(url, opts, false);
    throw new AnmeldungNoetig();
  }
  if (!r.ok) {
    const msg = (await r.json().catch(() => null))?.error?.message || r.statusText;
    if (r.status >= 500 || r.status === 429) throw new NetzFehler(`Google ist gerade nicht erreichbar (${r.status}).`);
    throw new ApiFehler(r.status, `Google meldet (${r.status}): ${msg}`);
  }
  return r;
}
const json = async (url, opts) => (await api(url, opts)).json();
const mit = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const blatt = (name) => `'${name}'`;

// ---------- Ordner und Tabelle ----------
let ids = JSON.parse(localStorage.getItem("kompressor.ids") || "{}");
let blaetterOk = false;

async function suche(rolle) {
  const q = `appProperties has { key='kompressorApp' and value='${rolle}' } and trashed=false`;
  return (await json(`${DRIVE}?q=${encodeURIComponent(q)}&fields=files(id)&orderBy=createdTime&pageSize=1`)).files[0]?.id;
}
const anlegen = async (name, mimeType, rolle, parent) =>
  (await json(`${DRIVE}?fields=id`, mit("POST", { name, mimeType, parents: parent ? [parent] : undefined, appProperties: { kompressorApp: rolle } }))).id;

/** true = Datei da; false = gelöscht. Netzfehler werden weitergereicht, damit nie versehentlich ein zweiter Ordner entsteht. */
async function vorhanden(id) {
  if (!id) return false;
  try { return !(await json(`${DRIVE}/${id}?fields=id,trashed`)).trashed; }
  catch (e) { if (e.status === 404) return false; throw e; }
}

export async function init() {
  if (!(await vorhanden(ids.sheet)) || !(await vorhanden(ids.sicherungen))) {
    const root = (await suche("root")) || (await anlegen("Kompressor-Logbuch", FOLDER, "root"));
    const sicherungen = (await suche("sicherungen")) || (await anlegen("Sicherungen", FOLDER, "sicherungen", root));
    const sheet = (await suche("db")) || (await anlegen("Kompressor-DB", "application/vnd.google-apps.spreadsheet", "db", root));
    ids = { root, sicherungen, sheet };
    localStorage.setItem("kompressor.ids", JSON.stringify(ids));
    blaetterOk = false;
  }
  if (blaetterOk) return;
  const da = (await json(`${SHEETS}/${ids.sheet}?fields=sheets.properties`)).sheets.map((s) => s.properties);
  const titel = new Set(da.map((p) => p.title));
  const requests = [];
  let fehlt = ALLE_BLAETTER.filter((t) => !titel.has(t));
  if (fehlt.length === ALLE_BLAETTER.length) { // neue Tabelle: das erste, leere Blatt umbenennen
    requests.push({ updateSheetProperties: { properties: { sheetId: da[0].sheetId, title: fehlt[0], gridProperties: { frozenRowCount: 1 } }, fields: "title,gridProperties.frozenRowCount" } });
    fehlt = fehlt.slice(1);
  }
  requests.push(...fehlt.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })));
  if (requests.length) await api(`${SHEETS}/${ids.sheet}:batchUpdate`, mit("POST", { requests }));
  blaetterOk = true;
}

export const links = () => ({
  ordner: ids.root ? `https://drive.google.com/drive/folders/${ids.root}` : "",
  tabelle: ids.sheet ? `https://docs.google.com/spreadsheets/d/${ids.sheet}` : "",
});

export async function laden() {
  const q = ALLE_BLAETTER.map((t) => `ranges=${encodeURIComponent(blatt(t))}`).join("&");
  const r = (await json(`${SHEETS}/${ids.sheet}/values:batchGet?${q}&valueRenderOption=UNFORMATTED_VALUE`)).valueRanges.map((v) => v.values || []);
  return {
    tabellen: Object.fromEntries(Object.keys(BLAETTER).map((t, i) => [t, ausZeilen(t, r[i])])),
    meta: Object.fromEntries(r.at(-1).slice(1).map(([k, v]) => [k, String(v ?? "")])),
  };
}

/** Kennung des letzten Schreibvorgangs, egal von welchem Gerät */
export async function stand() {
  const r = await json(`${SHEETS}/${ids.sheet}/values/${encodeURIComponent(blatt("Meta"))}?valueRenderOption=UNFORMATTED_VALUE`);
  return String((r.values || []).find(([k]) => k === "stand")?.[1] ?? "");
}

const spalte = (n) => { let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

export async function speichern(tabellen, meta) {
  const daten = Object.fromEntries(Object.entries(BLAETTER).map(([t, name]) => [name, zuZeilen(t, tabellen[t])]));
  daten.Meta = [["schluessel", "wert"], ...Object.entries(meta)];
  const info = await json(`${SHEETS}/${ids.sheet}?fields=sheets.properties`);
  const requests = [];
  for (const { properties: p } of info.sheets) {
    const d = daten[p.title];
    if (!d) continue;
    const rowCount = Math.max(p.gridProperties.rowCount, d.length + 100), columnCount = Math.max(p.gridProperties.columnCount, d[0].length);
    if (rowCount !== p.gridProperties.rowCount || columnCount !== p.gridProperties.columnCount)
      requests.push({ updateSheetProperties: { properties: { sheetId: p.sheetId, gridProperties: { rowCount, columnCount } }, fields: "gridProperties.rowCount,gridProperties.columnCount" } });
  }
  if (requests.length) await api(`${SHEETS}/${ids.sheet}:batchUpdate`, mit("POST", { requests }));
  // Erst schreiben, dann überzählige Zeilen leeren – so ist die Tabelle nie leer
  await api(`${SHEETS}/${ids.sheet}/values:batchUpdate`, mit("POST", { valueInputOption: "RAW",
    data: Object.entries(daten).map(([t, values]) => ({ range: `${blatt(t)}!A1`, values })) }));
  await api(`${SHEETS}/${ids.sheet}/values:batchClear`, mit("POST", {
    ranges: Object.entries(daten).map(([t, v]) => `${blatt(t)}!A${v.length + 1}:${spalte(v[0].length)}`) }));
}

// ---------- Sicherungen ----------
export async function sicherungenListe() {
  const q = `'${ids.sicherungen}' in parents and trashed=false`;
  const out = [];
  let seite = "";
  do {
    const r = await json(`${DRIVE}?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name,size,appProperties)&orderBy=${encodeURIComponent("name desc")}&pageSize=200${seite}`);
    out.push(...r.files);
    seite = r.nextPageToken ? `&pageToken=${encodeURIComponent(r.nextPageToken)}` : "";
  } while (seite);
  return out;
}

export async function sicherungHochladen(name, inhalt, appProperties) {
  const g = "kompressor" + Math.random().toString(36).slice(2);
  const meta = { name, parents: [ids.sicherungen], mimeType: "application/json", appProperties };
  const body = `--${g}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${g}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${inhalt}\r\n--${g}--`;
  return json(`${UPLOAD}?uploadType=multipart&fields=id,name,size,appProperties`, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${g}` }, body: new Blob([body]) });
}
export const sicherungLaden = async (id) => (await api(`${DRIVE}/${id}?alt=media`)).text();
export const inPapierkorb = (id) => api(`${DRIVE}/${id}?fields=id`, mit("PATCH", { trashed: true }));
export const benutzer = async () => (await json("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)")).user?.emailAddress || "";
