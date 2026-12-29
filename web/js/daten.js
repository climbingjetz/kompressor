// Rechen- und Speicherlogik (früher server.py). Die Oberfläche spricht sie über api(Methode, Pfad, Inhalt) an.
import { STANDARD } from "./standard.js";
import { TABELLEN, alles, lies, schreib } from "./db.js";
import { pruefe, flaschenText } from "./modell.js";

const TAETIGKEITEN = ["oelstand_geprueft", "oel_nachfuellen", "filterpatrone"];
const STORNO_MIT_FUELLUNG = "Füllung storniert";
export const FORMAT = "kompressor-logbuch";
const LOKALE_SICHERUNGEN = 10;
export const PROTOKOLL_MAX = 1000;

// ---------- Helfer ----------
const p2 = (n) => String(n).padStart(2, "0");
const tag = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const minute = (d) => `${tag(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const jetztLokal = () => { const d = new Date(); return `${minute(d)}:${p2(d.getSeconds())}`; };
/** Neuer Änderungszeitpunkt, garantiert später als der alte (auch bei leicht falsch gehender Uhr) */
const stempel = (alt) => {
  const j = Date.now(), a = alt ? Date.parse(alt) : 0;
  return new Date(Math.max(j, a + 1)).toISOString();
};
const neueId = (art) => `${art}-${jetztLokal().replace(/[-:]/g, "").replace("T", "-")}-${Math.random().toString(36).slice(2, 7)}`;
const rund = (x, n) => Number(x.toFixed(n));

const text = (v, max = 2000) => { const s = v == null ? "" : String(v).trim(); return s ? s.slice(0, max) : null; };
function zahl(v, feld, min = null) {
  if (v == null || v === "") return null;
  const x = Number(String(v).trim().replace(",", "."));
  if (!Number.isFinite(x)) throw new Error(`Feld „${feld}“ ist keine Zahl.`);
  if (min != null && x < min) throw new Error(`Feld „${feld}“ darf nicht kleiner als ${min} sein.`);
  return x;
}
function datum(v, feld = "Datum") {
  const s = text(v, 10);
  if (!s) return null;
  const d = new Date(s + "T12:00");
  if (!/^\d{4}-\d\d-\d\d$/.test(s) || isNaN(d) || tag(d) !== s) throw new Error(`${feld} ungültig.`);
  return s;
}
function uhrzeit(v, feld) {
  const s = text(v, 8);
  if (!s) return null;
  const m = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(s);
  if (!m || m[1] > 23 || m[2] > 59) throw new Error(`${feld} ungültig (Format HH:MM).`);
  return Number(m[1]) * 60 + Number(m[2]);
}
const ja = (v) => (v === false || v === 0 || v === "0" ? 0 : 1);
const lebt = (r) => !r.geloescht;
const gilt = (r) => !r.geloescht && !r.voided;
const neuesteZuerst = (a, b) => (b.ts > a.ts ? 1 : b.ts < a.ts ? -1 : b.created_at > a.created_at ? 1 : -1);

let beiAenderung = () => {};
export const setBeiAenderung = (fn) => (beiAenderung = fn);

function protokolliere(tx, action, entity, entity_id, data) {
  const geaendert = stempel();
  return tx.setze("protokoll", { id: neueId("p"), ts: jetztLokal(), action, entity, entity_id: entity_id || null,
    data: data === undefined ? null : JSON.stringify(data).slice(0, 8000), geraet: geraetName(), geaendert, _cloud: null });
}

export function geraetId() {
  let id = localStorage.getItem("geraet.id");
  if (!id) localStorage.setItem("geraet.id", (id = Math.random().toString(36).slice(2, 10)));
  return id;
}
export function geraetName() {
  const u = navigator.userAgent;
  return localStorage.getItem("geraet.name") || (/iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Handy (Android)" : /Windows/.test(u) ? "PC (Windows)" : /Mac/.test(u) ? "Mac" : "PC");
}

// ---------- Lesen ----------
const einstellungenAus = (rows) => {
  const s = structuredClone(STANDARD);
  for (const r of rows) if (r.id in STANDARD) s[r.id] = r.wert;
  return s;
};
const laufzeit = (fuell, von, bis) => fuell.reduce((a, f) => a + (gilt(f) && (!von || f.ts >= von) && (!bis || f.ts < bis) ? f.runtime_min : 0), 0);
const basis = (s) => Number(s.base_hours) || 0;

function mitTaetigkeiten(f, wart) {
  const activities = {};
  for (const w of wart) if (w.fill_id === f.id && lebt(w) && (!w.voided || w.void_reason === STORNO_MIT_FUELLUNG)) activities[w.kind] = w;
  return { ...f, date: f.ts.slice(0, 10), start: f.ts.slice(11, 16), end: f.end_ts.slice(11, 16), activities };
}
const ausJahr = (rows, jahr) => rows.filter((r) => lebt(r) && (!jahr || r.ts.startsWith(jahr))).sort(neuesteZuerst);
const listeFuellungen = (d, jahr) => ausJahr(d.fuellungen, jahr).map((f) => mitTaetigkeiten(f, d.wartungen));
function listeWartungen(d, jahr) {
  const s = einstellungenAus(d.einstellungen);
  return ausJahr(d.wartungen, jahr).map((w) => ({ ...w, hours: rund(basis(s) + laufzeit(d.fuellungen, null, w.ts) / 60, 2) }));
}
function listeFlaschen(d) {
  const st = {};
  for (const f of d.fuellungen.filter(gilt)) for (const c of f.cylinders) {
    if (!c.cylinder_no) continue;
    const x = (st[c.cylinder_no] ||= { n: 0, zuletzt: "" });
    x.n++; if (f.ts > x.zuletzt) x.zuletzt = f.ts;
  }
  return d.flaschen.filter(lebt).map((c) => ({ ...c, fill_count: st[c.name]?.n || 0, last_fill: st[c.name]?.zuletzt || null }))
    .sort((a, b) => b.active - a.active || a.name.localeCompare(b.name, "de", { sensitivity: "base" }));
}

const tageZwischen = (a, b) => Math.round((Date.parse(b + "T00:00Z") - Date.parse(a + "T00:00Z")) / 864e5);
const tagPlus = (a, n) => new Date(Date.parse(a + "T00:00Z") + n * 864e5).toISOString().slice(0, 10);
const letzte = (wart, kind) => wart.filter((w) => gilt(w) && w.kind === kind).sort(neuesteZuerst)[0];

function faelligkeiten(d, s, stunden) {
  const heute = tag(), start = /^\d{4}-\d\d-\d\d$/.test(s.commission_date || "") ? s.commission_date : null;
  return s.kinds.filter((k) => k.interval_h || k.interval_d).map((k) => {
    const w = letzte(d.wartungen, k.key), quoten = [];
    const it = { key: k.key, name: k.name, hint: k.hint || "", interval_h: k.interval_h, interval_d: k.interval_d, last_ts: w?.ts || null };
    if (k.interval_h) {
      const h = w ? laufzeit(d.fuellungen, w.ts) / 60 : stunden;
      it.hours_since = rund(h, 3); it.hours_left = rund(k.interval_h - h, 3); quoten.push(h / k.interval_h);
    }
    const ref = w ? w.ts.slice(0, 10) : start;
    if (k.interval_d && ref) {
      const t = tageZwischen(ref, heute);
      it.days_since = t; it.days_left = k.interval_d - t; it.due_date = tagPlus(ref, k.interval_d); quoten.push(t / k.interval_d);
    }
    const r = quoten.length ? Math.max(...quoten) : 0;
    it.ratio = rund(r, 3);
    it.status = r >= 1 ? "due" : !w ? "never" : r >= 0.8 ? "soon" : "ok";
    return it;
  });
}

function filterInfo(d) {
  const w = letzte(d.wartungen, "filterpatrone");
  if (!w) return null;
  const g = d.wartungen.filter((x) => gilt(x) && x.kind === "filter_gewogen" && x.ts > w.ts).sort(neuesteZuerst)[0];
  return { changed_ts: w.ts, new_weight_g: w.weight_new_g, old_weight_g: w.weight_old_g, minutes_since: laufzeit(d.fuellungen, w.ts),
    ...(g ? { weighed_ts: g.ts, weighed_g: g.weight_new_g || g.weight_old_g } : {}) };
}

const eindeutig = (werte, max) => [...new Set(werte.filter(Boolean))].slice(0, max);

async function zustand() {
  const d = await alles();
  const s = einstellungenAus(d.einstellungen);
  const fuell = d.fuellungen.filter(gilt).sort(neuesteZuerst), wart = d.wartungen.filter(gilt).sort(neuesteZuerst);
  const stunden = basis(s) + laufzeit(d.fuellungen) / 60;
  const jahr = new Date().getFullYear(), fj = fuell.filter((f) => f.ts.startsWith(String(jahr))), cj = fj.flatMap((f) => f.cylinders);
  const oel = letzte(wart, "oelwechsel"), nach = wart.filter((w) => w.kind === "oel_nachfuellen" && w.ts >= (oel?.ts || ""));
  const flaschen = listeFlaschen(d), warnBis = tagPlus(tag(), 60);
  return {
    settings: s, current_hours: rund(stunden, 3), due: faelligkeiten(d, s, stunden), filter: filterInfo(d),
    stats: {
      year: jahr, fills_year: fj.length, runtime_min_year: laufzeit(fj), cylinders_year: cj.length,
      air_m3_year: rund(cj.reduce((a, c) => a + (c.volume_l || 0) * (c.pressure_bar || 0), 0) / 1000, 1),
      oil_change_ts: oel?.ts || null, hours_since_oil_change: oel ? rund(laufzeit(d.fuellungen, oel.ts) / 60, 2) : null,
      oil_topup_ml_since_change: nach.reduce((a, w) => a + (w.amount_ml || 0), 0), oil_topups_since_change: nach.length,
      oil_last_topup: nach[0]?.ts || null, oil_last_check: letzte(wart, "oelstand_geprueft")?.ts || null,
    },
    last_fill: fuell[0] ? mitTaetigkeiten(fuell[0], d.wartungen) : null,
    suggest: { owners: eindeutig([...fuell.flatMap((f) => f.cylinders.map((c) => c.owner)), ...flaschen.map((c) => c.owner)], 200),
      operators: eindeutig([...fuell, ...wart].map((x) => x.operator), 50) },
    cylinders: flaschen, cylinder_warnings: flaschen.filter((c) => c.active && c.test_due && c.test_due <= warnBis),
    years: eindeutig([...d.fuellungen, ...d.wartungen].filter(lebt).map((x) => x.ts.slice(0, 4)), 100).sort().reverse(),
    leer: ![...d.fuellungen, ...d.wartungen, ...d.flaschen].some(lebt),
  };
}

async function auswertung(jahr) {
  const d = await alles(), rows = {}, n = jahr ? 7 : 4;
  const zeile = (k) => (rows[k] ||= { period: k, fills: 0, runtime_min: 0, cylinders: 0, liters: 0, air_l: 0, oil_topups: 0, oil_ml: 0, maintenance: 0 });
  const passt = (r) => gilt(r) && (!jahr || r.ts.startsWith(jahr));
  if (jahr) for (let m = 1; m <= 12; m++) zeile(`${jahr}-${p2(m)}`);
  for (const f of d.fuellungen.filter(passt)) {
    const x = zeile(f.ts.slice(0, n));
    x.fills++; x.runtime_min += f.runtime_min; x.cylinders += f.cylinders.length;
    for (const c of f.cylinders) { x.liters += c.volume_l || 0; x.air_l += (c.volume_l || 0) * (c.pressure_bar || 0); }
  }
  for (const w of d.wartungen.filter(passt)) {
    const x = zeile(w.ts.slice(0, n));
    if (w.kind === "oel_nachfuellen") { x.oil_topups++; x.oil_ml += w.amount_ml || 0; }
    else if (!["oelstand_geprueft", "filter_gewogen"].includes(w.kind)) x.maintenance++;
  }
  const out = Object.values(rows).sort((a, b) => a.period.localeCompare(b.period)), total = {};
  for (const r of out) for (const [k, v] of Object.entries(r)) if (k !== "period") total[k] = (total[k] || 0) + v;
  return { year: jahr, rows: out, total };
}

// ---------- Füllungen ----------
function fuellungAus(b) {
  const d = datum(b.date);
  if (!d) throw new Error("Datum fehlt.");
  const st = uhrzeit(b.start, "Startzeit"), en = uhrzeit(b.end, "Endzeit");
  let rt = zahl(b.runtime_min, "Laufzeit", 0);
  if (st == null) throw new Error("Startzeit fehlt.");
  let dauer;
  if (en != null) {
    if (en === st) throw new Error("Start- und Endzeit sind gleich. Bitte Endzeit prüfen.");
    dauer = en - st + (en < st ? 1440 : 0); // über Mitternacht
    if (rt == null) rt = dauer;
    else if (rt > dauer + 0.5) throw new Error(`Laufzeit (${rt} min) ist länger als Start bis Ende (${dauer} min).`);
  } else if (rt != null) dauer = Math.round(rt);
  else throw new Error("Bitte Endzeit oder Laufzeit angeben.");
  if (rt <= 0) throw new Error("Laufzeit muss größer als 0 sein.");
  if (rt > 600) throw new Error("Laufzeit über 10 h. Bitte Zeiten prüfen.");
  const [j, m, t] = d.split("-").map(Number), ende = new Date(j, m - 1, t, 0, st + dauer);
  const cylinders = (b.cylinders || []).filter((c) => text(c.owner) || text(c.cylinder_no) || text(c.volume_l)).map((c) => ({
    owner: text(c.owner, 200), cylinder_no: text(c.cylinder_no, 100), volume_l: zahl(c.volume_l, "Flaschenvolumen", 0),
    pressure_bar: zahl(c.pressure_bar, "Fülldruck", 0), gas: text(c.gas, 50) || "Luft", test_ok: ja(c.test_ok) }));
  const taetig = {};
  for (const k of TAETIGKEITEN) if (b.activities?.[k]) {
    const a = b.activities[k];
    taetig[k] = { amount_ml: zahl(a.amount_ml, "Ölmenge", 0), weight_old_g: zahl(a.weight_old_g, "Gewicht alte Patrone", 0), weight_new_g: zahl(a.weight_new_g, "Gewicht neue Patrone", 0) };
  }
  return [{ ts: `${d}T${p2(Math.floor(st / 60))}:${p2(st % 60)}`, end_ts: minute(ende), runtime_min: rund(rt, 1), operator: text(b.operator, 200),
    condensate_drained: ja(b.condensate_drained), notes: text(b.notes), cylinders }, taetig];
}

const LEERE_WARTUNG = { amount_ml: null, weight_old_g: null, weight_new_g: null, part_no: null, cost: null, operator: null, notes: null, fill_id: null };
const neu = (id, felder) => ({ id, ...felder, created_at: jetztLokal(), updated_at: jetztLokal(), geaendert: stempel(), geloescht: null, _cloud: null });
const geaendertZu = (alt, felder) => ({ ...alt, ...felder, updated_at: jetztLokal(), geaendert: stempel(alt.geaendert) });

/** Häkchen der Füllung ↔ Wartungseinträge. Zeitpunkt = Start der Füllung, ein Filterwechsel zählt also ab dieser Füllung. */
async function taetigkeitenAbgleichen(tx, f, taetig) {
  const alle = await tx.alle("wartungen");
  const da = Object.fromEntries(alle.filter((w) => w.fill_id === f.id && gilt(w)).map((w) => [w.kind, w]));
  for (const [kind, a] of Object.entries(taetig)) {
    const alt = da[kind];
    if (alt) {
      if (alt.ts !== f.ts || Object.keys(a).some((k) => alt[k] !== a[k])) await tx.setze("wartungen", geaendertZu(alt, { ts: f.ts, ...a }));
    } else {
      const id = `${f.id}~${kind}`, frueher = alle.find((w) => w.id === id);
      const felder = { ...LEERE_WARTUNG, ts: f.ts, kind, ...a, operator: f.operator, fill_id: f.id, voided: 0, void_reason: null };
      if (!frueher) await tx.setze("wartungen", neu(id, felder));
      else if (frueher.geloescht) await tx.setze("wartungen", geaendertZu(frueher, { ...felder, geloescht: null }));
      else await tx.setze("wartungen", neu(neueId("w"), felder)); // Kennung ist durch einen umgewidmeten Eintrag belegt
    }
  }
  for (const [kind, w] of Object.entries(da)) if (TAETIGKEITEN.includes(kind) && !taetig[kind]) await tx.setze("wartungen", geaendertZu(w, { geloescht: new Date().toISOString() }));
}

async function hole(tx, tabelle, id, was) {
  const r = await tx.hole(tabelle, id);
  if (!r || r.geloescht) throw new Error(`${was} nicht gefunden.`);
  return r;
}

async function fuellungSpeichern(id, body) {
  const [felder, taetig] = fuellungAus(body);
  return schreib(async (tx) => {
    const alt = id ? await hole(tx, "fuellungen", id, "Füllung") : null;
    const f = alt ? geaendertZu(alt, felder) : neu(neueId("f"), { ...felder, voided: 0, void_reason: null });
    await tx.setze("fuellungen", f);
    if (!f.voided) await taetigkeitenAbgleichen(tx, f, taetig);
    await protokolliere(tx, alt ? "update" : "create", "fill", f.id, alt ? { alt, neu: felder, taetigkeiten: taetig } : { ...felder, taetigkeiten: taetig });
    return mitTaetigkeiten(f, await tx.alle("wartungen"));
  });
}

// ---------- Wartung ----------
async function wartungSpeichern(id, b) {
  return schreib(async (tx) => {
    const s = einstellungenAus(await tx.alle("einstellungen"));
    if (!s.kinds.some((k) => k.key === b.kind)) throw new Error("Unbekannte Wartungsart.");
    const [d, z] = String(b.ts || "").split("T"), tagOk = datum(d), min = uhrzeit(z || "00:00", "Uhrzeit");
    if (!tagOk) throw new Error("Datum/Uhrzeit fehlt.");
    const felder = { ts: `${tagOk}T${p2(Math.floor(min / 60))}:${p2(min % 60)}`, kind: b.kind, amount_ml: zahl(b.amount_ml, "Menge (ml)", 0),
      weight_old_g: zahl(b.weight_old_g, "Gewicht alt", 0), weight_new_g: zahl(b.weight_new_g, "Gewicht neu", 0), part_no: text(b.part_no, 200),
      cost: zahl(b.cost, "Kosten", 0), operator: text(b.operator, 200), notes: text(b.notes) };
    const alt = id ? await hole(tx, "wartungen", id, "Eintrag") : null;
    const w = alt ? geaendertZu(alt, felder) : neu(neueId("w"), { ...LEERE_WARTUNG, ...felder, voided: 0, void_reason: null });
    await tx.setze("wartungen", w);
    await protokolliere(tx, alt ? "update" : "create", "maintenance", w.id, alt ? { alt, neu: felder } : felder);
    return w;
  });
}

// ---------- Storno, Löschen, Zurückholen ----------
const ENT = { fills: ["fuellungen", "fill"], maintenance: ["wartungen", "maintenance"] };

async function stornieren(art, id, b) {
  const [tabelle, entity] = ENT[art], voided = b.voided === false ? 0 : 1, grund = text(b.reason, 500);
  if (voided && !grund) throw new Error("Bitte einen Grund für die Stornierung angeben.");
  return schreib(async (tx) => {
    const r = await hole(tx, tabelle, id, "Eintrag");
    await tx.setze(tabelle, geaendertZu(r, { voided, void_reason: voided ? grund : null }));
    if (entity === "fill") for (const w of await tx.alle("wartungen")) {
      if (w.fill_id !== id || w.geloescht) continue;
      if (voided && !w.voided) await tx.setze("wartungen", geaendertZu(w, { voided: 1, void_reason: STORNO_MIT_FUELLUNG }));
      if (!voided && w.voided && w.void_reason === STORNO_MIT_FUELLUNG) await tx.setze("wartungen", geaendertZu(w, { voided: 0, void_reason: null }));
    }
    await protokolliere(tx, voided ? "void" : "unvoid", entity, id, { grund });
    return { ok: true };
  });
}

async function loeschen(entity, ids) {
  if (!ids?.length) throw new Error("Keine Einträge ausgewählt.");
  const tabelle = entity === "fill" ? "fuellungen" : "wartungen";
  await lokaleSicherung(`vor Löschen (${ids.length})`);
  return schreib(async (tx) => {
    const geloescht = new Date().toISOString();
    for (const id of ids) {
      const r = await hole(tx, tabelle, id, "Eintrag");
      await tx.setze(tabelle, geaendertZu(r, { geloescht }));
      if (entity === "fill") for (const w of await tx.alle("wartungen")) if (w.fill_id === id && !w.geloescht) await tx.setze("wartungen", geaendertZu(w, { geloescht }));
      await protokolliere(tx, "delete", entity, id, { alt: r });
    }
    return { ok: true, deleted: ids.length };
  });
}

/** Gelöschte Einträge (ohne Tätigkeiten, die nur mit ihrer Füllung gelöscht wurden) */
async function papierkorb() {
  const d = await alles();
  const tot = new Map(d.fuellungen.filter((f) => f.geloescht).map((f) => [f.id, f]));
  return [...[...tot.values()].map((f) => ({ entity: "fill", ...mitTaetigkeiten(f, []) })),
    ...d.wartungen.filter((w) => w.geloescht && !w.fill_id).map((w) => ({ entity: "maintenance", ...w }))]
    .sort((a, b) => b.geloescht.localeCompare(a.geloescht)).slice(0, 50);
}

async function zurueckholen(entity, id) {
  return schreib(async (tx) => {
    const tabelle = entity === "fill" ? "fuellungen" : "wartungen", r = await tx.hole(tabelle, id);
    if (!r?.geloescht) throw new Error("Eintrag ist nicht gelöscht.");
    await tx.setze(tabelle, geaendertZu(r, { geloescht: null }));
    if (entity === "fill") for (const w of await tx.alle("wartungen")) if (w.fill_id === id && w.geloescht === r.geloescht) await tx.setze("wartungen", geaendertZu(w, { geloescht: null }));
    await protokolliere(tx, "undelete", entity, id);
    return { ok: true };
  });
}

// ---------- Flaschen und Einstellungen ----------
async function flascheSpeichern(id, b) {
  const name = text(b.name, 100);
  if (!name) throw new Error("Bitte einen Namen für die Flasche angeben.");
  const felder = { name, volume_l: zahl(b.volume_l, "Volumen", 0), material: text(b.material, 50), owner: text(b.owner, 200),
    test_due: datum(b.test_due, "Prüfdatum"), notes: text(b.notes), active: ja(b.active) };
  return schreib(async (tx) => {
    if ((await tx.alle("flaschen")).some((c) => lebt(c) && c.id !== id && c.name === name)) throw new Error(`Eine Flasche mit dem Namen „${name}“ gibt es schon.`);
    const alt = id ? await hole(tx, "flaschen", id, "Flasche") : null;
    const c = alt ? geaendertZu(alt, felder) : neu(neueId("c"), felder);
    await tx.setze("flaschen", c);
    await protokolliere(tx, alt ? "update" : "create", "cylinder", c.id, alt ? { alt, neu: felder } : felder);
    return c;
  });
}

const ZAHLEN = { base_hours: "Std. vor Aufzeichnung", default_pressure_bar: "Standard-Druck", condensate_reminder_min: "Kondensat-Erinnerung" };
function einstellungPruefen(k, v) {
  if (k === "kinds") return v.map((i) => ({ key: String(i.key || "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 40), name: text(i.name, 100),
    interval_h: zahl(i.interval_h, "Intervall h", 0) || null, interval_d: Math.trunc(zahl(i.interval_d, "Intervall Tage", 0) || 0) || null,
    hint: text(i.hint, 300) || "", fields: text(i.fields, 20) || "" })).filter((i) => i.key && i.name);
  if (k === "parts") return v.filter((i) => text(i.name) || text(i.part_no)).map((i) => ({ category: text(i.category, 50) || "Sonstiges", name: text(i.name, 200) || "",
    part_no: text(i.part_no, 100) || "", pack: text(i.pack, 100) || "", supplier: text(i.supplier, 200) || "", price: zahl(i.price, "Preis", 0), notes: text(i.notes, 300) || "" }));
  return k in ZAHLEN ? zahl(v, ZAHLEN[k], 0) || 0 : text(v, 300) || "";
}
async function einstellungenSpeichern(b) {
  return schreib(async (tx) => {
    const rows = await tx.alle("einstellungen"), s = einstellungenAus(rows), anders = {};
    for (const [k, v] of Object.entries(b)) {
      if (!(k in STANDARD)) continue;
      const wert = einstellungPruefen(k, v);
      if (JSON.stringify(wert) === JSON.stringify(s[k])) continue;
      const alt = rows.find((r) => r.id === k);
      anders[k] = { alt: s[k], neu: wert };
      await tx.setze("einstellungen", { id: k, wert, geaendert: stempel(alt?.geaendert), _cloud: alt?._cloud || null });
    }
    if (Object.keys(anders).length) await protokolliere(tx, "update", "settings", null, anders);
    return { ok: true };
  });
}

// ---------- Sicherung und Wiederherstellung ----------
const zaehle = (d) => ({ fills: d.fuellungen.filter(gilt).length, maintenance: d.wartungen.filter(gilt).length,
  last_fill: d.fuellungen.filter(gilt).map((f) => f.ts).sort().at(-1) || null });

/** Kennung des Inhalts: Zwei Sicherungen mit gleicher Kennung haben denselben Stand */
const inhaltsKennung = (d) => {
  let h = 5381, n = 0;
  for (const t of TABELLEN) if (t !== "protokoll") for (const z of d[t].map((r) => `${r.id}@${r.geaendert}`).sort()) { n++; for (let i = 0; i < z.length; i++) h = ((h * 33) ^ z.charCodeAt(i)) >>> 0; }
  return `${n}-${h.toString(36)}`;
};

export async function sicherungBauen(grund) {
  const d = await alles();
  const daten = Object.fromEntries(TABELLEN.map((t) => [t, d[t].map(({ _cloud, ...r }) => r)]));
  const erstellt = jetztLokal();
  return { name: `kompressor_${erstellt.slice(0, 10)}_${erstellt.slice(11).replace(/:/g, "")}.json`, erstellt, grund, info: zaehle(d), stand: inhaltsKennung(d),
    inhalt: JSON.stringify({ format: FORMAT, version: 1, erstellt, grund, daten }) };
}

export async function lokaleSicherung(grund) {
  const s = await sicherungBauen(grund);
  await schreib(async (tx) => {
    await tx.setze("sicherungen", { id: s.name, erstellt: s.erstellt, grund, info: s.info, stand: s.stand, inhalt: s.inhalt });
    const alt = (await tx.alle("sicherungen")).map((x) => x.id).sort();
    for (const id of alt.slice(0, -LOKALE_SICHERUNGEN)) await tx.entferne("sicherungen", id);
  }, ["sicherungen"]);
  return s;
}
export const lokaleSicherungen = async () => (await lies((tx) => tx.alle("sicherungen"), ["sicherungen"])).sort((a, b) => b.id.localeCompare(a.id));

/** Täglich eine lokale Sicherung, wenn sich seit der letzten etwas geändert hat */
export async function taeglicheSicherung() {
  const [letzteS] = await lokaleSicherungen();
  if (letzteS?.erstellt.slice(0, 10) === tag()) return;
  const d = await alles();
  if ((d.fuellungen.length || d.wartungen.length) && letzteS?.stand !== inhaltsKennung(d)) await lokaleSicherung("täglich");
}

export function sicherungPruefen(inhalt) {
  let o;
  try { o = JSON.parse(inhalt); } catch { throw new Error("Die Datei ist beschädigt oder keine Logbuch-Sicherung (.json)."); }
  if (o?.format !== FORMAT || !o.daten) throw new Error("Die Datei ist keine Sicherung des Kompressor-Logbuchs.");
  const d = {};
  for (const t of TABELLEN) {
    d[t] = (o.daten[t] || []).map((r) => pruefe(t, r));
    if (new Set(d[t].map((r) => r.id)).size !== d[t].length) throw new Error("Die Datei enthält doppelte Kennungen.");
  }
  return { daten: d, info: zaehle(d) };
}

/** Ersetzt den aktuellen Stand. Er gilt danach als neuester und geht beim Abgleich an alle Geräte. */
async function wiederherstellen(inhalt, quelle) {
  const { daten, info } = sicherungPruefen(inhalt);
  const sicherung = await lokaleSicherung("vor Wiederherstellung");
  await schreib(async (tx) => {
    for (const t of ["fuellungen", "wartungen", "flaschen", "einstellungen"]) {
      const da = new Map((await tx.alle(t)).map((r) => [r.id, r]));
      for (const r of daten[t]) {
        const alt = da.get(r.id);
        await tx.setze(t, { ...r, geaendert: stempel(alt && alt.geaendert > r.geaendert ? alt.geaendert : r.geaendert), _cloud: null });
        da.delete(r.id);
      }
      for (const r of da.values()) { // gab es im Backup noch nicht
        if (t === "einstellungen") await tx.setze(t, { ...r, wert: STANDARD[r.id] ?? null, geaendert: stempel(r.geaendert) });
        else if (!r.geloescht) await tx.setze(t, geaendertZu(r, { geloescht: new Date().toISOString() }));
      }
    }
    const da = new Set((await tx.alle("protokoll")).map((r) => r.id));
    for (const r of daten.protokoll) if (!da.has(r.id)) await tx.setze("protokoll", { ...r, _cloud: null });
    await protokolliere(tx, "restore", "database", null, { quelle, info });
  });
  return { ok: true, info, safety_backup: sicherung.name };
}

// ---------- CSV ----------
const csvZelle = (v) => {
  const s = v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (kopf, zeilen) => "\ufeff" + [kopf, ...zeilen].map((z) => z.map(csvZelle).join(";")).join("\r\n") + "\r\n"; // BOM → Excel erkennt UTF-8
export async function exportieren(was, jahr) {
  const d = await alles(), namen = Object.fromEntries(einstellungenAus(d.einstellungen).kinds.map((k) => [k.key, k.name]));
  const suffix = `${jahr ? "_" + jahr : ""}_${tag()}.csv`;
  if (was === "fuellungen") return [`fuellungen${suffix}`, csv(["datum", "start", "ende", "laufzeit_min", "flaschen_anzahl", "flaschen", "taetigkeiten", "bediener", "kondensat_abgelassen", "bemerkung", "storniert", "storno_grund", "erstellt", "geaendert"],
    listeFuellungen(d, jahr).reverse().map((f) => [f.date, f.start, f.end, f.runtime_min, f.cylinders.length, flaschenText(f.cylinders), Object.keys(f.activities).map((k) => namen[k] || k).join(" | "), f.operator, f.condensate_drained, f.notes, f.voided, f.void_reason, f.created_at, f.updated_at]))];
  if (was === "wartung") return [`wartung${suffix}`, csv(["datum", "betriebsstunden", "art", "menge_ml", "gewicht_alt_g", "gewicht_neu_g", "teil_oelsorte", "kosten", "durchgefuehrt_von", "bemerkung", "storniert", "storno_grund", "erstellt", "geaendert"],
    listeWartungen(d, jahr).reverse().map((w) => [w.ts.replace("T", " "), w.hours, namen[w.kind] || w.kind, w.amount_ml, w.weight_old_g, w.weight_new_g, w.part_no, w.cost, w.operator, w.notes, w.voided, w.void_reason, w.created_at, w.updated_at]))];
  if (was === "flaschen") return [`flaschen${suffix}`, csv(["name", "volumen_l", "material", "eigentuemer", "naechste_pruefung", "bemerkung", "aktiv", "fuellungen", "letzte_fuellung"],
    listeFlaschen(d).map((c) => [c.name, c.volume_l, c.material, c.owner, c.test_due, c.notes, c.active, c.fill_count, c.last_fill]))];
  return [`aenderungsprotokoll${suffix}`, csv(["zeit", "geraet", "aktion", "art", "eintrag", "daten"], d.protokoll.sort((a, b) => a.geaendert.localeCompare(b.geaendert)).map((p) => [p.ts, p.geraet, p.action, p.entity, p.entity_id, p.data]))];
}

// ---------- Verteiler ----------
export async function api(methode, pfad, b = {}) {
  const u = new URL(pfad, "http://x"), t = u.pathname.split("/").slice(2), jahr = u.searchParams.get("year") || "", id = t[1] && decodeURIComponent(t[1]);
  const schreibt = methode !== "GET";
  const erg = await (async () => {
    switch (`${methode} ${t[0]}`) {
      case "GET state": return zustand();
      case "GET fills": {
        const l = listeFuellungen(await alles(), id ? "" : jahr);
        if (!id) return l;
        const f = l.find((x) => x.id === id);
        if (!f) throw new Error("Füllung nicht gefunden.");
        return f;
      }
      case "POST fills": return t[2] === "void" ? stornieren("fills", id, b) : fuellungSpeichern(null, b);
      case "PUT fills": return fuellungSpeichern(id, b);
      case "GET maintenance": return listeWartungen(await alles(), jahr);
      case "POST maintenance": return t[2] === "void" ? stornieren("maintenance", id, b) : wartungSpeichern(null, b);
      case "PUT maintenance": return wartungSpeichern(id, b);
      case "POST cylinders": return flascheSpeichern(null, b);
      case "PUT cylinders": return flascheSpeichern(id, b);
      case "PUT settings": return einstellungenSpeichern(b);
      case "GET report": return auswertung(jahr);
      case "GET audit": return (await alles()).protokoll.sort((x, y) => y.geaendert.localeCompare(x.geaendert)).slice(0, 300);
      case "POST delete": return loeschen(b.entity, b.ids);
      case "GET trash": return papierkorb();
      case "POST undelete": return zurueckholen(b.entity, b.id);
      case "GET current": return zaehle(await alles());
      case "POST restore": return wiederherstellen(b.inhalt, b.quelle);
      default: throw new Error("Nicht gefunden.");
    }
  })();
  if (schreibt) beiAenderung();
  return erg;
}
