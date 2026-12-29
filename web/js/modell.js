// Aufbau der Datensätze und Umwandlung in Zeilen der Google-Tabelle.
// Jeder Datensatz hat "id" und "geaendert" (UTC). Beim Abgleich gewinnt die zuletzt geänderte Fassung.
// Gelöschtes bleibt als Zeile mit "geloescht" stehen, damit die Löschung auf allen Geräten ankommt.
//   s = Text, n = Zahl, j = JSON, x = nur zum Lesen in der Tabelle (wird nie zurückgelesen)
export const SPALTEN = {
  fuellungen: { id: "s", ts: "s", end_ts: "s", runtime_min: "n", flaschen_text: "x", operator: "s", condensate_drained: "n", notes: "s",
    voided: "n", void_reason: "s", cylinders: "j", created_at: "s", updated_at: "s", geaendert: "s", geloescht: "s" },
  wartungen: { id: "s", ts: "s", kind: "s", amount_ml: "n", weight_old_g: "n", weight_new_g: "n", part_no: "s", cost: "n", operator: "s", notes: "s",
    fill_id: "s", voided: "n", void_reason: "s", created_at: "s", updated_at: "s", geaendert: "s", geloescht: "s" },
  flaschen: { id: "s", name: "s", volume_l: "n", material: "s", owner: "s", test_due: "s", notes: "s", active: "n",
    created_at: "s", updated_at: "s", geaendert: "s", geloescht: "s" },
  einstellungen: { id: "s", wert: "j", geaendert: "s" },
  protokoll: { id: "s", ts: "s", action: "s", entity: "s", entity_id: "s", data: "s", geraet: "s", geaendert: "s" },
};
export const BLAETTER = { fuellungen: "Füllungen", wartungen: "Wartungen", flaschen: "Flaschen", einstellungen: "Einstellungen", protokoll: "Protokoll" };

const PFLICHT = { fuellungen: ["ts", "end_ts", "runtime_min"], wartungen: ["ts", "kind"], flaschen: ["name"], einstellungen: [], protokoll: ["ts"] };
const ID = /^[\w~.-]{1,120}$/;
const ZEIT = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/;
const UTC = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

export const flaschenText = (cyl) => (cyl || []).map((c) =>
  [c.cylinder_no, c.volume_l ? `${c.volume_l} l` : "", c.pressure_bar ? `${c.pressure_bar} bar` : ""].filter(Boolean).join(" ")).join(" | ");

/** Prüft und bereinigt einen Datensatz aus Datei oder Tabelle. Wirft bei unbrauchbaren Daten. */
export function pruefe(tabelle, o) {
  const out = {};
  for (const [k, typ] of Object.entries(SPALTEN[tabelle])) {
    const v = o?.[k];
    if (typ === "x") continue;
    if (v == null || v === "") { out[k] = null; continue; }
    if (typ === "s") out[k] = String(v);
    else if (typ === "n") {
      out[k] = Number(v);
      if (!Number.isFinite(out[k])) throw new Error(`„${k}“ ist keine Zahl (${v})`);
    } else out[k] = v;
  }
  if (!ID.test(out.id || "")) throw new Error("Kennung (id) fehlt oder ist ungültig");
  if (!UTC.test(out.geaendert || "")) throw new Error(`„geaendert“ ist ungültig bei ${out.id}`);
  for (const k of PFLICHT[tabelle]) if (out[k] == null) throw new Error(`„${k}“ fehlt bei ${out.id}`);
  for (const k of ["ts", "end_ts"]) if (out[k] != null && !ZEIT.test(out[k])) throw new Error(`„${k}“ ist kein gültiger Zeitpunkt bei ${out.id}`);
  if (out.test_due && !/^\d{4}-\d\d-\d\d$/.test(out.test_due)) throw new Error(`Prüfdatum ungültig bei ${out.id}`);
  if ("voided" in out) out.voided = out.voided ? 1 : 0;
  if ("active" in out) out.active = out.active === 0 ? 0 : 1;
  if ("fill_id" in out && out.fill_id && !ID.test(out.fill_id)) throw new Error(`Füllungs-Kennung ungültig bei ${out.id}`);
  if (tabelle === "fuellungen") {
    out.condensate_drained = out.condensate_drained === 0 ? 0 : 1;
    const zahl = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    const txt = (v) => (v == null || v === "" ? null : String(v));
    out.cylinders = (Array.isArray(out.cylinders) ? out.cylinders : []).map((c) => ({ owner: txt(c.owner), cylinder_no: txt(c.cylinder_no),
      volume_l: zahl(c.volume_l), pressure_bar: zahl(c.pressure_bar), gas: txt(c.gas) || "Luft", test_ok: c.test_ok === 0 || c.test_ok === false ? 0 : 1 }));
  }
  return out;
}

export function zuZeilen(tabelle, liste) {
  const cols = Object.entries(SPALTEN[tabelle]);
  const nach = (o) => o.ts || o.name || o.id; // zeitlich sortiert, damit die Tabelle lesbar bleibt
  return [cols.map(([k]) => k), ...[...liste].sort((a, b) => nach(a).localeCompare(nach(b))).map((o) => cols.map(([k, typ]) =>
    k === "flaschen_text" ? flaschenText(o.cylinders) : o[k] == null ? "" : typ === "j" ? JSON.stringify(o[k]) : o[k]))];
}

export function ausZeilen(tabelle, zeilen = []) {
  const [kopf, ...rest] = zeilen;
  if (!kopf) return [];
  return rest.map((z, i) => [z, i + 2]).filter(([z]) => z.some((x) => x !== "" && x != null)).map(([z, nr]) => {
    try {
      const o = Object.fromEntries(kopf.map((k, i) => [k, z[i]]));
      for (const [k, typ] of Object.entries(SPALTEN[tabelle])) if (typ === "j" && typeof o[k] === "string" && o[k] !== "") o[k] = JSON.parse(o[k]);
      return pruefe(tabelle, o);
    } catch (e) {
      // Lieber anhalten als eine von Hand veränderte Zeile beim nächsten Schreiben zu verlieren
      throw new Error(`Google-Tabelle, Blatt „${BLAETTER[tabelle]}“, Zeile ${nr}: ${e.message}. Es wurde nichts verändert.`);
    }
  });
}
