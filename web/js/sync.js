// Abgleich zwischen diesem Gerät und Google Drive.
// Regel: Je Eintrag gewinnt die zuletzt geänderte Fassung ("geaendert"). Gelöschtes ist nur markiert, eine fehlende Zeile löscht nie etwas.
// Vor und nach dem Schreiben wird geprüft, ob ein anderes Gerät dazwischenkam – dann beginnt der Abgleich von vorn.
// "_cloud" (nur lokal) = Stand des Eintrags, der zuletzt sicher in der Tabelle gelandet ist.
import { TABELLEN, alles, schreib } from "./db.js";
import * as google from "./google.js";
import { geraetId, geraetName, sicherungBauen, jetztLokal, PROTOKOLL_MAX } from "./daten.js";

const TAGE_ALLE = 30;
export const sync = {
  verbunden: localStorage.getItem("kompressor.verbunden") === "1", laeuft: false, offen: 0, fehler: "", brauchtAnmeldung: false,
  letzter: localStorage.getItem("kompressor.letzter") || "", geraete: JSON.parse(localStorage.getItem("kompressor.geraete") || "[]"),
  sicherungen: JSON.parse(localStorage.getItem("kompressor.sicherungen") || "[]"), sicherungFehler: "",
};
let melde = () => {}, neueDaten = () => {};
export const verbindeAnzeige = (a, b) => { melde = a; neueDaten = b; };

const merke = (k, v) => localStorage.setItem("kompressor." + k, typeof v === "string" ? v : JSON.stringify(v));

export async function zaehleOffen() {
  const d = await alles();
  sync.offen = TABELLEN.filter((t) => t !== "protokoll").reduce((a, t) => a + d[t].filter((r) => r._cloud !== r.geaendert).length, 0);
  melde();
}

/** Führt beide Stände zusammen. ziel = kompletter neuer Stand, runter = lokal zu übernehmen, hoch = Tabelle muss geschrieben werden */
export function zusammenfuehren(lokal, fern) {
  const ziel = {}, runter = {}, weg = [];
  let hoch = false;
  for (const t of TABELLEN) {
    const l = new Map(lokal[t].map((r) => [r.id, r])), f = new Map(fern[t].map((r) => [r.id, r]));
    ziel[t] = []; runter[t] = [];
    for (const id of new Set([...f.keys(), ...l.keys()])) {
      const a = l.get(id), b = f.get(id);
      ziel[t].push(!b || (a && a.geaendert > b.geaendert) ? a : b);
    }
    if (t === "protokoll" && ziel[t].length > PROTOKOLL_MAX) {
      ziel[t].sort((x, y) => x.geaendert.localeCompare(y.geaendert) || x.id.localeCompare(y.id));
      weg.push(...ziel[t].splice(0, ziel[t].length - PROTOKOLL_MAX).map((r) => r.id).filter((id) => l.has(id)));
    }
    for (const r of ziel[t]) {
      if (r !== f.get(r.id) && r.geaendert !== f.get(r.id)?.geaendert) hoch = true;
      if (r.geaendert !== l.get(r.id)?.geaendert) runter[t].push(r);
    }
  }
  return { ziel, runter, weg, hoch };
}

/** Übernimmt fremde Einträge und merkt, was sicher in der Tabelle steht. Inzwischen lokal Geändertes bleibt unangetastet. */
function uebernehmen(runter, weg, inCloud) {
  return schreib(async (tx) => {
    for (const t of TABELLEN) {
      for (const r of runter[t]) {
        const da = await tx.hole(t, r.id);
        if (!da || da.geaendert < r.geaendert) await tx.setze(t, { ...r, _cloud: r.geaendert });
      }
      for (const r of inCloud?.[t] || []) {
        const da = await tx.hole(t, r.id);
        if (da && da.geaendert === r.geaendert && da._cloud !== r.geaendert) await tx.setze(t, { ...da, _cloud: r.geaendert });
      }
    }
    for (const id of weg) await tx.entferne("protokoll", id);
  });
}

async function datenAbgleichen() {
  await google.init();
  for (let versuch = 0; versuch < 4; versuch++) {
    const { tabellen: fern, meta } = await google.laden();
    const { ziel, runter, weg, hoch } = zusammenfuehren(await alles(), fern);
    const fremd = TABELLEN.some((t) => t !== "protokoll" && runter[t].length);
    await uebernehmen(runter, weg, null);
    if (fremd) neueDaten();
    const ich = "geraet." + geraetId();
    let altesZeichen = 0;
    try { altesZeichen = Date.parse(JSON.parse(meta[ich] || "{}").zeit) || 0; } catch { /* neu schreiben */ }
    if (hoch || Date.now() - altesZeichen > 12 * 36e5) {
      if ((await google.stand()) !== (meta.stand || "")) continue;
      meta.stand = `${new Date().toISOString()} ${Math.random().toString(36).slice(2, 8)}`;
      meta[ich] = JSON.stringify({ name: geraetName(), zeit: new Date().toISOString() });
      await google.speichern(ziel, meta);
      if ((await google.stand()) !== meta.stand) continue;
    }
    await uebernehmen(Object.fromEntries(TABELLEN.map((t) => [t, []])), [], ziel);
    sync.geraete = Object.entries(meta).filter(([k]) => k.startsWith("geraet.")).map(([k, v]) => { try { return { ...JSON.parse(v), ich: k === ich }; } catch { return null; } }).filter(Boolean);
    merke("geraete", sync.geraete);
    return;
  }
  throw new Error("Ein anderes Gerät gleicht gerade ab. Es geht gleich automatisch weiter.");
}

/** Sicherungen in Drive: höchstens eine pro Tag automatisch, 30 Tage alle, danach die neueste je Monat */
async function driveSicherung(erzwingen, grund) {
  const eintrag = (f) => ({ id: f.id, name: f.name, size: Number(f.size) || 0, stand: f.appProperties?.stand,
    info: f.appProperties?.fills != null ? { fills: Number(f.appProperties.fills), maintenance: Number(f.appProperties.maintenance), last_fill: f.appProperties.last_fill || null } : null });
  let liste = (await google.sicherungenListe()).filter((f) => /^kompressor_\d{4}-\d\d-\d\d_\d{6}\.json$/.test(f.name)).map(eintrag);
  const s = await sicherungBauen(grund);
  const heute = jetztLokal().slice(0, 10), neueste = liste[0];
  if (erzwingen || ((s.info.fills || s.info.maintenance) && neueste?.stand !== s.stand && neueste?.name.slice(11, 21) !== heute)) {
    const f = await google.sicherungHochladen(s.name, s.inhalt, { stand: s.stand, fills: String(s.info.fills), maintenance: String(s.info.maintenance), last_fill: s.info.last_fill || "" });
    liste = [eintrag(f), ...liste.filter((x) => x.id !== f.id)];
  }
  const g = new Date(Date.now() - TAGE_ALLE * 864e5), p = (n) => String(n).padStart(2, "0"), grenze = `${g.getFullYear()}-${p(g.getMonth() + 1)}-${p(g.getDate())}`;
  const monate = new Set();
  const behalten = [];
  for (const f of liste) { // neueste zuerst
    const t = f.name.slice(11, 21), m = t.slice(0, 7);
    if (t >= grenze || !monate.has(m)) { behalten.push(f); if (t < grenze) monate.add(m); }
    else await google.inPapierkorb(f.id);
  }
  sync.sicherungen = behalten;
  merke("sicherungen", behalten);
}

let nochmal = false;
/** ausKlick = true: darf das Google-Anmeldefenster öffnen und meldet Fehler an den Aufrufer */
export async function abgleichen({ ausKlick = false, sicherung = false } = {}) {
  if (!sync.verbunden) return;
  if (!navigator.onLine) { if (ausKlick) throw new Error("Kein Netz. Deine Daten sind auf diesem Gerät gespeichert."); return; }
  if (sync.laeuft) { nochmal = true; if (!ausKlick) return; while (sync.laeuft) await new Promise((r) => setTimeout(r, 200)); }
  sync.laeuft = true; nochmal = false; melde();
  google.setInteraktiv(ausKlick);
  try {
    // Nur ein Browser-Tab gleichzeitig
    await navigator.locks.request("kompressor-sync", async () => {
      await datenAbgleichen();
      sync.letzter = new Date().toISOString(); merke("letzter", sync.letzter);
      sync.fehler = ""; sync.brauchtAnmeldung = false;
      try { await driveSicherung(sicherung, sicherung ? "manuell" : "täglich"); sync.sicherungFehler = ""; }
      catch (e) { sync.sicherungFehler = e.message; if (sicherung) throw e; }
    });
  } catch (e) {
    sync.brauchtAnmeldung = !!e.anmeldung;
    sync.fehler = e.anmeldung ? "" : e.message;
    if (ausKlick) throw e;
  } finally {
    google.setInteraktiv(false);
    sync.laeuft = false;
    await zaehleOffen();
    if (nochmal) baldAbgleichen();
  }
}

let timer;
export function baldAbgleichen(ms = 2500) {
  clearTimeout(timer);
  timer = setTimeout(() => abgleichen(), ms);
}

export async function verbinden() {
  google.setInteraktiv(true);
  await google.anmelden();
  sync.verbunden = true; merke("verbunden", "1");
  await abgleichen({ ausKlick: true });
  try { localStorage.setItem("google.email", await google.benutzer()); } catch { /* nur für die Kontovorauswahl */ }
  melde();
}

/** Trennt nur dieses Logbuch. Die Anmeldung der Burgen-App bleibt bestehen, die Daten auch. */
export function trennen() {
  sync.verbunden = false;
  localStorage.removeItem("kompressor.verbunden");
  melde();
}

export function starteAbgleich() {
  zaehleOffen();
  baldAbgleichen(800);
  if (sync.verbunden) google.ladeGoogle().catch(() => {});
  addEventListener("online", () => { melde(); baldAbgleichen(1000); });
  addEventListener("offline", melde);
  document.addEventListener("visibilitychange", () => !document.hidden && baldAbgleichen(500));
  setInterval(() => !document.hidden && abgleichen(), 5 * 60000);
}
