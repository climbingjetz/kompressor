// Kompressor-Logbuch – Oberfläche (Vanilla JS, keine Abhängigkeiten)
import { api, exportieren, lokaleSicherung, lokaleSicherungen, taeglicheSicherung, sicherungBauen, sicherungPruefen, setBeiAenderung } from "./js/daten.js";
import { sync, verbindeAnzeige, zaehleOffen, abgleichen, baldAbgleichen, verbinden, trennen, starteAbgleich } from "./js/sync.js";
import { getClientId, setClientId, links, ladeGoogle, sicherungLaden } from "./js/google.js";

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const view = $("#view");
let S = null; // Zustand der App

// ------------------------------------------------------------------ Helfer
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = (n, d = 1) => (n == null || n === "" || isNaN(n)) ? "–" : Number(n).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const nf0 = (n) => nf(n, 0);
const parseNum = (v) => { if (v == null || v === "") return null; const x = parseFloat(String(v).replace(",", ".")); return isNaN(x) ? null : x; };
const pad = (n) => String(n).padStart(2, "0");
const isoDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const localIso = (d = new Date()) => `${isoDate(d)}T${hhmm(d)}`;
const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const fmtD = (s) => { if (!s) return "–"; const [y, m, d] = s.slice(0, 10).split("-"); return `${d}.${m}.${y}`; };
const fmtDW = (s) => s ? `${WD[new Date(s.slice(0, 10) + "T12:00").getDay()]} ${fmtD(s)}` : "–";
const fmtDT = (s) => s ? `${fmtD(s)}${s.length > 10 ? " " + s.slice(11, 16) : ""}` : "–";
/** Minuten → "35 min" / "1 h 05 min" */
const fmtMin = (m) => { if (m == null) return "–"; m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)} min`; };
/** Stunden → "12,3 h" bzw. kleine Werte in Minuten */
const fmtH = (h) => h == null ? "–" : (Math.abs(h) < 1 ? `${Math.round(h * 60)} min` : `${nf(h, 1)} h`);
const kindOf = (k) => S.settings.kinds.find((x) => x.key === k) || { name: k };
const kindName = (k) => kindOf(k).name;
const minutesBetween = (a, b) => { const [h1, m1] = a.split(":").map(Number), [h2, m2] = b.split(":").map(Number); let d = h2 * 60 + m2 - (h1 * 60 + m1); if (d < 0) d += 1440; return d; }; // gleiche Zeit = 0, nicht 24 h

function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "show" + (err ? " err" : "");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = ""), err ? 5000 : 2600);
}

async function refresh() {
  const [neu, backup] = await Promise.all([api("GET", "/api/state"), sicherungsStand()]);
  S = { ...neu, backup };
  $("#top-hours").textContent = nf(S.current_hours, 1);
  $("#brand-name").textContent = S.settings.compressor_name || "Kompressor-Logbuch";
  return S;
}

function dialog(title, bodyHtml, buttons) {
  const d = $("#dlg");
  d.innerHTML = `<div class="dh"><span>${esc(title)}</span><button class="x" aria-label="Schließen" style="min-height:32px;padding:2px 10px">✕</button></div>
    <div class="db">${bodyHtml}</div><div class="df"></div>`;
  const foot = $(".df", d);
  (buttons || []).forEach((b) => {
    const el = document.createElement("button");
    el.textContent = b.label;
    if (b.cls) el.className = b.cls;
    el.onclick = async () => { if ((await b.onClick?.(d)) !== false) d.close(); };
    foot.appendChild(el);
  });
  $(".x", d).onclick = () => d.close();
  d.showModal();
  return d;
}

/** Eigener Bestätigungs-/Eingabedialog (ersetzt confirm/prompt, die Browser blockieren können).
 *  ask({title, text, ok, danger, input}) → true/false bzw. eingegebener Text oder null */
function ask({ title, text = "", ok = "OK", cancel = "Abbrechen", danger = false, input = null, placeholder = "" }) {
  return new Promise((resolve) => {
    const d = $("#dlg2");
    d.innerHTML = `<form method="dialog"><div class="dh"><span>${esc(title)}</span></div>
      <div class="db"><p style="margin-top:0">${text}</p>${input !== null ? `<input name="v" value="${esc(input)}" placeholder="${esc(placeholder)}" required>` : ""}</div>
      <div class="df"><button type="button" class="c">${esc(cancel)}</button><button type="submit" class="${danger ? "danger-solid" : "primary"}">${esc(ok)}</button></div></form>`;
    let done = false;
    const finish = (v) => { if (!done) { done = true; d.close(); resolve(v); } };
    $(".c", d).onclick = () => finish(input !== null ? null : false);
    $("form", d).onsubmit = (e) => { e.preventDefault(); const v = input !== null ? $("[name=v]", d).value.trim() : true; if (input !== null && !v) return; finish(v); };
    d.onclose = () => finish(input !== null ? null : false);
    d.showModal();
    (input !== null ? $("[name=v]", d) : $("[type=submit]", d)).focus();
  });
}

function datalists() {
  const sg = S.suggest;
  return `<datalist id="dl-ops">${sg.operators.map((o) => `<option value="${esc(o)}">`).join("")}</datalist>
    <datalist id="dl-owners">${sg.owners.map((o) => `<option value="${esc(o)}">`).join("")}</datalist>
    <datalist id="dl-cyl">${S.cylinders.filter((c) => c.active).map((c) => `<option value="${esc(c.name)}">${c.volume_l ? nf0(c.volume_l) + " l" : ""}</option>`).join("")}</datalist>`;
}

// ------------------------------------------------------------------ Router
const routes = { "": home, fuellung: fillPage, wartung: maintForm, logbuch: logbook, auswertung: reportView, einstellungen: settingsView, backup: backupView };
const tabOf = { "": "home", fuellung: "home", wartung: "maint", logbuch: "log", auswertung: "report", einstellungen: "settings", backup: "settings" };

async function router() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query] = raw.split("?");
  const [name, id] = path.split("/");
  const params = new URLSearchParams(query || "");
  $$(".tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === tabOf[name || ""]));
  clearInterval(Timer.tick);
  beruehrt = false;
  try {
    await refresh();
    await (routes[name] || home)(id ? decodeURIComponent(id) : null, params);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="banner err">Fehler: ${esc(e.message)}</div>
      <button onclick="router()">Erneut versuchen</button>`;
  }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", router);
window.router = router;

// Neue Daten von einem anderen Gerät: Seite neu zeichnen, aber nie über angefangene Eingaben hinweg
let beruehrt = false;
view.addEventListener("input", () => (beruehrt = true));
view.addEventListener("click", (e) => { if (e.target.closest(".chip, .rm, .t-stop, #sel-toggle, #add-part")) beruehrt = true; });
function neueDatenAnzeigen() {
  if (beruehrt || $("dialog[open]")) return;
  const y = scrollY;
  router().then(() => scrollTo(0, y));
}

// ------------------------------------------------------------------ Stoppuhr
const Timer = {
  key: "kompressor.timer",
  get() { try { return JSON.parse(localStorage.getItem(this.key)); } catch { return null; } },
  set(v) { v ? localStorage.setItem(this.key, JSON.stringify(v)) : localStorage.removeItem(this.key); },
  tick: null,
};

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.25);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.3);
    });
  } catch {}
}

// ------------------------------------------------------------------ Füllformular (Schnell + Detail)
function cylRow(c = {}, full = false) {
  const p = c.pressure_bar ?? S.settings.default_pressure_bar;
  if (!full) {
    return `<div class="cyl compact">
      <input name="cylinder_no" list="dl-cyl" placeholder="Flasche" value="${esc(c.cylinder_no)}" autocomplete="off" aria-label="Flasche">
      <input name="volume_l" inputmode="decimal" placeholder="l" value="${esc(c.volume_l ?? "")}" aria-label="Volumen Liter">
      <input name="pressure_bar" inputmode="decimal" placeholder="bar" value="${esc(p ?? "")}" aria-label="Druck bar">
      <input type="hidden" name="owner" value="${esc(c.owner)}"><input type="hidden" name="gas" value="${esc(c.gas || "Luft")}">
      <input type="checkbox" name="test_ok" ${c.test_ok === 0 ? "" : "checked"} hidden>
      <button type="button" class="rm" title="Flasche entfernen" aria-label="Flasche entfernen">✕</button>
    </div>`;
  }
  return `<div class="cyl">
    <button type="button" class="rm" title="Flasche entfernen" aria-label="Flasche entfernen">✕</button>
    <div class="row">
      <div class="field"><label>Flasche</label><input name="cylinder_no" list="dl-cyl" value="${esc(c.cylinder_no)}" autocomplete="off"></div>
      <div class="field"><label>Eigentümer</label><input name="owner" list="dl-owners" value="${esc(c.owner)}" autocomplete="off"></div>
    </div>
    <div class="row three">
      <div class="field"><label>Volumen (l)</label><input name="volume_l" inputmode="decimal" value="${esc(c.volume_l ?? "")}"></div>
      <div class="field"><label>Druck (bar)</label><input name="pressure_bar" inputmode="decimal" value="${esc(p ?? "")}"></div>
      <div class="field"><label>Gas</label><select name="gas">${["Luft", "Nitrox", "Sonstiges"].map((g) => `<option ${(c.gas || "Luft") === g ? "selected" : ""}>${g}</option>`).join("")}</select></div>
    </div>
    <label class="check"><input type="checkbox" name="test_ok" ${c.test_ok === 0 ? "" : "checked"}> Prüffrist gültig / Sichtprüfung OK</label>
  </div>`;
}

/**
 * Rendert das Füllformular in `box`.
 * opts: { fill (bei Bearbeitung), full (Detailansicht), onSaved }
 */
function renderFillForm(box, opts = {}) {
  const edit = opts.fill || null;
  const full = !!opts.full;
  const t = edit ? null : Timer.get();
  const f = edit || {
    date: t ? isoDate(new Date(t.start)) : isoDate(),
    start: t ? hhmm(new Date(t.start)) : "",
    end: "", runtime_min: "",
    operator: S.settings.default_operator, condensate_drained: 1, notes: "", cylinders: [],
  };
  const chips = S.cylinders.filter((c) => c.active);
  const A = (edit && edit.activities) || {};

  box.innerHTML = `
    <form class="card fill-card ${t ? "running" : ""}" autocomplete="off">
      <div class="fc-head">
        <h2>${edit ? `Füllung vom ${fmtD(edit.ts)} bearbeiten` : "Füllung erfassen"}</h2>
        ${edit ? "" : `<div class="timer-box">
          <span class="clock num" hidden>0:00:00</span>
          <button type="button" class="t-start primary small-btn" ${t ? "hidden" : ""}>▶ Jetzt starten</button>
          <button type="button" class="t-stop primary small-btn" ${t ? "" : "hidden"}>■ Jetzt beenden</button>
        </div>`}
      </div>
      <div class="cond small" hidden></div>
      <div class="when">
        <div class="field"><label>Datum</label><input type="date" name="date" value="${esc(f.date)}" required></div>
        <div class="field"><label>Start</label><input type="time" name="start" value="${esc(f.start)}" required></div>
        <div class="field"><label>Ende</label><input type="time" name="end" value="${esc(f.end)}"></div>
        <div class="field rt"><label>Laufzeit (min)</label><input name="runtime_min" inputmode="numeric" value="${esc(f.runtime_min ?? "")}"></div>
      </div>
      <div class="small muted rt-hint"></div>

      <label style="margin-top:8px">Flaschen</label>
      ${chips.length ? `<div class="chips">${chips.map((c) => `<button type="button" class="chip" data-id="${esc(c.id)}">＋ ${esc(c.name)}${c.volume_l ? ` <span class="muted">${nf0(c.volume_l)} l</span>` : ""}</button>`).join("")}
        <button type="button" class="chip add-other">＋ andere</button></div>`
        : `<p class="small muted">Tipp: Lege unter <a href="#/einstellungen">Setup → Flaschen</a> deine Flaschen an, dann reicht ein Antippen.</p>`}
      <div class="cyls">${(f.cylinders.length ? f.cylinders : (chips.length ? [] : [{}])).map((c) => cylRow(c, full)).join("")}</div>
      ${chips.length ? "" : `<button type="button" class="add-other">＋ weitere Flasche</button>`}

      <label style="margin-top:12px">Tätigkeiten bei dieser Füllung</label>
      <div class="acts">
        <label class="act-item"><input type="checkbox" name="a_oelstand_geprueft" ${A.oelstand_geprueft ? "checked" : ""}> Ölstand geprüft</label>
        <div class="act-item">
          <label><input type="checkbox" name="a_oel_nachfuellen" ${A.oel_nachfuellen ? "checked" : ""}> Öl nachgefüllt</label>
          <span class="act-extra" ${A.oel_nachfuellen ? "" : "hidden"}><input name="a_oel_ml" inputmode="decimal" placeholder="ml (optional)" value="${esc(A.oel_nachfuellen?.amount_ml ?? "")}" aria-label="Ölmenge in ml"></span>
        </div>
        <div class="act-item">
          <label><input type="checkbox" name="a_filterpatrone" ${A.filterpatrone ? "checked" : ""}> Filterpatrone gewechselt</label>
          <span class="act-extra" ${A.filterpatrone ? "" : "hidden"}>
            <input name="a_f_old" inputmode="decimal" placeholder="alt g" value="${esc(A.filterpatrone?.weight_old_g ?? "")}" aria-label="Gewicht alte Patrone in g">
            <input name="a_f_new" inputmode="decimal" placeholder="neu g" value="${esc(A.filterpatrone?.weight_new_g ?? "")}" aria-label="Gewicht neue Patrone in g">
          </span>
        </div>
      </div>

      ${full ? `
        <div class="row" style="margin-top:10px">
          <div class="field"><label>Bediener</label><input name="operator" list="dl-ops" value="${esc(f.operator)}"></div>
          <div class="field"><label>&nbsp;</label><label class="check" style="margin:8px 0"><input type="checkbox" name="condensate_drained" ${f.condensate_drained ? "checked" : ""}> Kondensat abgelassen</label></div>
        </div>`
      : `<input type="hidden" name="operator" value="${esc(f.operator)}"><input type="checkbox" name="condensate_drained" checked hidden>`}
      <div class="field" style="margin-top:10px"><label>Bemerkung</label><input name="notes" value="${esc(f.notes)}" placeholder="optional"></div>
      <div class="actions">
        <button class="primary big" type="submit" style="flex:1">${edit ? "Änderungen speichern" : "Füllung speichern"}</button>
        ${edit ? `<button type="button" class="big cancel" style="flex:0 0 auto;width:auto">Abbrechen</button>` : ""}
        ${!edit && !full ? `<a class="btn" href="#/fuellung" title="Mehr Felder: Eigentümer, Gas, Prüffrist, Bediener">Details …</a>` : ""}
      </div>
    </form>`;

  const form = $("form", box);
  const fd = form.date, fs = form.start, fe = form.end, fr = form.runtime_min;
  const hint = $(".rt-hint", form);
  let rtManual = !!(edit && edit.runtime_min && edit.start && edit.end && Math.abs(minutesBetween(edit.start, edit.end) - edit.runtime_min) > 0.5);

  const updHint = () => {
    if (fs.value && fe.value) {
      const span = minutesBetween(fs.value, fe.value), rt = parseNum(fr.value);
      hint.textContent = rt != null && Math.abs(rt - span) > 0.5
        ? `Start bis Ende = ${fmtMin(span)} · Laufzeit ${fmtMin(rt)} (Pause ${fmtMin(span - rt)})`
        : span === 0 ? "Start und Ende sind gleich – bitte Endzeit prüfen"
        : `= ${fmtMin(span)}${fe.value < fs.value ? " (über Mitternacht)" : ""}`;
    } else hint.textContent = "";
  };
  const fromTimes = () => { if (fs.value && fe.value && !rtManual) fr.value = minutesBetween(fs.value, fe.value); updHint(); };
  fs.addEventListener("input", fromTimes);
  fe.addEventListener("input", fromTimes);
  fr.addEventListener("input", () => {
    rtManual = fr.value !== "";
    if (fs.value && !fe.value && parseNum(fr.value)) { /* Ende wird beim Speichern berechnet */ }
    updHint();
  });
  fromTimes();

  // Flaschen
  const cyls = $(".cyls", form);
  const addCyl = (c) => { cyls.insertAdjacentHTML("beforeend", cylRow(c, full)); };
  form.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip[data-id]");
    if (chip) {
      const c = S.cylinders.find((x) => x.id === chip.dataset.id);
      addCyl({ cylinder_no: c.name, volume_l: c.volume_l, owner: c.owner });
      chip.classList.add("used");
    }
    if (e.target.closest(".add-other")) { addCyl({}); $$(".cyl", cyls).at(-1).querySelector("input").focus(); }
    if (e.target.closest(".rm")) e.target.closest(".cyl").remove();
  });
  // Tätigkeiten: Zusatzfelder nur bei gesetztem Häkchen zeigen
  $$(".act-item", form).forEach((it) => {
    const cb = $("input[type=checkbox]", it), ex = $(".act-extra", it);
    if (ex) cb.addEventListener("change", () => { ex.hidden = !cb.checked; if (cb.checked) $("input", ex).focus(); });
  });
  cyls.addEventListener("change", (e) => {
    if (e.target.name !== "cylinder_no") return;
    const known = S.cylinders.find((c) => c.name === e.target.value);
    if (!known) return;
    const row = e.target.closest(".cyl");
    if (known.volume_l && !row.querySelector("[name=volume_l]").value) row.querySelector("[name=volume_l]").value = known.volume_l;
    if (known.owner && !row.querySelector("[name=owner]").value) row.querySelector("[name=owner]").value = known.owner;
  });

  // Stoppuhr
  if (!edit) {
    const clock = $(".clock", form), cond = $(".cond", form);
    const condMs = (S.settings.condensate_reminder_min || 15) * 60000;
    const tick = () => {
      const tm = Timer.get();
      if (!tm || !document.body.contains(form)) { clearInterval(Timer.tick); return; }
      const s = Math.floor((Date.now() - tm.start) / 1000);
      clock.textContent = `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
      const left = condMs - (Date.now() - tm.lastCond);
      if (left <= 0) {
        cond.innerHTML = `<b>💧 Kondensat ablassen!</b> <button type="button" class="t-cond small-btn">erledigt</button>`;
        cond.className = "cond small alert";
        if (!tm.alerted) {
          tm.alerted = true; Timer.set(tm);
          beep(); navigator.vibrate?.([400, 200, 400, 200, 400]);
          if (window.Notification?.permission === "granted") new Notification("Kondensat ablassen!", { body: "Abscheider & Patronenkammer entwässern" });
        }
      } else {
        cond.innerHTML = `Läuft · Kondensat in ${Math.ceil(left / 60000)} min <button type="button" class="t-cond small-btn">💧 jetzt abgelassen</button>`;
        cond.className = "cond small muted";
      }
    };
    const running = (on) => {
      form.classList.toggle("running", on);
      clock.hidden = !on; cond.hidden = !on;
      $(".t-start", form).hidden = on; $(".t-stop", form).hidden = !on;
      clearInterval(Timer.tick);
      if (on) { tick(); Timer.tick = setInterval(tick, 1000); }
    };
    $(".t-start", form).onclick = () => {
      const now = new Date();
      Timer.set({ start: now.getTime(), lastCond: now.getTime() });
      fd.value = isoDate(now); fs.value = hhmm(now); fe.value = ""; fr.value = ""; rtManual = false; updHint();
      if (window.Notification && Notification.permission === "default") Notification.requestPermission();
      running(true);
    };
    $(".t-stop", form).onclick = () => {
      const tm = Timer.get(); Timer.set(null); running(false);
      const st = new Date(tm.start), now = new Date();
      fd.value = isoDate(st); fs.value = hhmm(st); fe.value = hhmm(now);
      rtManual = false; fromTimes();
      // Unter 1 Minute (Start und Ende in derselben Minute): mindestens 1 min, Endzeit = Start + 1 min
      if (!parseNum(fr.value)) {
        fe.value = hhmm(new Date(st.getTime() + 60000));
        fromTimes();
      }
      toast("Endzeit übernommen – Flaschen prüfen und speichern");
    };
    form.addEventListener("click", (e) => {
      if (!e.target.closest(".t-cond")) return;
      const tm = Timer.get(); if (!tm) return;
      tm.lastCond = Date.now(); tm.alerted = false; Timer.set(tm); toast("Kondensat abgelassen ✓"); tick();
    });
    if (t) running(true);
  } else {
    $(".cancel", form).onclick = () => history.back();
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (Timer.get() && !edit) { if (!(await ask({ title: "Stoppuhr läuft", text: "Die Stoppuhr läuft noch. Jetzt beenden und speichern?", ok: "Beenden & speichern" }))) return; $(".t-stop", form).click(); }
    if (!fe.value && !fr.value) { toast("Bitte Endzeit oder Laufzeit angeben.", true); fe.focus(); return; }
    const body = {
      date: fd.value, start: fs.value, end: fe.value, runtime_min: fr.value,
      operator: form.operator.value, condensate_drained: form.condensate_drained.checked, notes: form.notes.value,
      activities: Object.fromEntries([
        form.a_oelstand_geprueft.checked && ["oelstand_geprueft", {}],
        form.a_oel_nachfuellen.checked && ["oel_nachfuellen", { amount_ml: form.a_oel_ml.value }],
        form.a_filterpatrone.checked && ["filterpatrone", { weight_old_g: form.a_f_old.value, weight_new_g: form.a_f_new.value }],
      ].filter(Boolean)),
      cylinders: $$(".cyl", form).map((b) => ({
        cylinder_no: $("[name=cylinder_no]", b).value, owner: $("[name=owner]", b).value,
        volume_l: $("[name=volume_l]", b).value, pressure_bar: $("[name=pressure_bar]", b).value,
        gas: $("[name=gas]", b).value, test_ok: $("[name=test_ok]", b).checked,
      })).filter((c) => c.cylinder_no || c.volume_l || c.owner),
    };
    if (!body.cylinders.length && !(await ask({ title: "Keine Flasche", text: "Es ist keine Flasche eingetragen. Trotzdem speichern?", ok: "Trotzdem speichern" }))) return;
    if (body.cylinders.some((c) => !c.test_ok) && !(await ask({ title: "Prüffrist", text: "Mindestens eine Flasche ist ohne gültige Prüffrist markiert. Trotzdem speichern?", ok: "Trotzdem speichern" }))) return;
    try {
      const saved = edit ? await api("PUT", `/api/fills/${edit.id}`, body) : await api("POST", "/api/fills", body);
      toast(`Füllung gespeichert ✓  (${fmtMin(saved.runtime_min)})`);
      opts.onSaved?.(saved);
    } catch (err) { toast(err.message, true); }
  };
}

// ------------------------------------------------------------------ Übersicht
function home() {
  const st = S.stats;
  const order = { due: 0, soon: 1, ok: 2, never: 3 };
  const due = [...S.due].sort((a, c) => order[a.status] - order[c.status] || c.ratio - a.ratio);
  const dueCount = due.filter((d) => d.status === "due").length;

  let banners = "";
  if (dueCount) banners += `<div class="banner err">${dueCount} Wartung${dueCount > 1 ? "en" : ""} fällig – siehe Wartungsstatus</div>`;
  S.cylinder_warnings.forEach((c) => {
    banners += `<div class="banner ${c.test_due < isoDate() ? "err" : "warn"}">Flasche „${esc(c.name)}“: Prüfung ${c.test_due < isoDate() ? "abgelaufen" : "fällig"} am ${fmtD(c.test_due)}</div>`;
  });

  const fi = S.filter;
  view.innerHTML = `
    ${datalists()}
    <div id="bk-banner">${cloudBanner()}</div>
    ${banners}
    <div id="quick-fill"></div>
    <div class="quick">
      <button onclick="location.hash='#/wartung?kind=oel_nachfuellen'">🛢 Öl nachgefüllt</button>
      <button id="oil-ok">✓ Ölstand OK</button>
      <button onclick="location.hash='#/wartung'">🔧 Wartung</button>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="v">${nf(S.current_hours, 1)} h</div><div class="l">Betriebsstunden gesamt</div></div>
      <div class="kpi"><div class="v">${fmtMin(st.runtime_min_year)}</div><div class="l">Laufzeit ${st.year}</div></div>
      <div class="kpi"><div class="v">${nf0(st.fills_year)}</div><div class="l">Füllvorgänge ${st.year}</div></div>
      <div class="kpi"><div class="v">${nf0(st.cylinders_year)}</div><div class="l">Flaschen ${st.year}${st.air_m3_year ? ` · ${nf(st.air_m3_year, 1)} m³` : ""}</div></div>
    </div>
    <div class="grid two">
      <div class="card">
        <h2>Wartungsstatus</h2>
        ${due.map(dueItem).join("") || `<p class="muted">Keine Intervalle definiert.</p>`}
      </div>
      <div>
        <div class="card">
          <h2>Filterpatrone</h2>
          ${fi ? `<p>Gewechselt am <b>${fmtD(fi.changed_ts)}</b><br>
             Laufzeit seitdem: <b>${fmtMin(fi.minutes_since)}</b></p>
             ${fi.new_weight_g ? `<p class="small">Neugewicht ${nf(fi.new_weight_g, 1)} g → gesättigt ab ca. <b>${nf(fi.new_weight_g + 14, 1)} g</b>
               ${fi.weighed_g ? `<br>Zuletzt gewogen ${fmtD(fi.weighed_ts)}: <b>${nf(fi.weighed_g, 1)} g</b> (+${nf(fi.weighed_g - fi.new_weight_g, 1)} g)` : ""}</p>` : ""}
             ${partLine("Filterpatrone")}
             <button class="small-btn" onclick="location.hash='#/wartung?kind=filter_gewogen'">⚖ Patrone gewogen</button>
             <button class="small-btn" onclick="location.hash='#/wartung?kind=filterpatrone'">Patrone gewechselt</button>`
          : `<p class="muted">Noch kein Patronenwechsel erfasst.</p><button class="small-btn" onclick="location.hash='#/wartung?kind=filterpatrone'">Patronenwechsel erfassen</button>`}
        </div>
        <div class="card">
          <h2>Öl</h2>
          <p>${st.oil_change_ts ? `Letzter Ölwechsel: <b>${fmtD(st.oil_change_ts)}</b> · seitdem ${fmtH(st.hours_since_oil_change)}` : "Kein Ölwechsel erfasst"}<br>
          Nachgefüllt seitdem: <b>${st.oil_topups_since_change}×</b>${st.oil_topup_ml_since_change ? ` (${nf0(st.oil_topup_ml_since_change)} ml)` : ""}${st.oil_last_topup ? `, zuletzt ${fmtD(st.oil_last_topup)}` : ""}<br>
          Ölstand zuletzt geprüft: <b>${st.oil_last_check ? fmtD(st.oil_last_check) : "–"}</b></p>
          ${S.settings.oil_type ? `<p class="muted small">Ölsorte: ${esc(S.settings.oil_type)}</p>` : ""}${partLine("Öl")}
        </div>
        <div class="card">
          <h2>Letzte Füllung</h2>
          ${S.last_fill ? `<p>${fmtDW(S.last_fill.ts)} · ${S.last_fill.start}–${S.last_fill.end} · <b>${fmtMin(S.last_fill.runtime_min)}</b></p>` : `<p class="muted">Noch keine Füllung erfasst.</p>`}
        </div>
        <div class="card">
          <h2>Cloud & Backup</h2>
          <div id="bk-card">${cloudKurz()}</div>
          <div class="actions"><button onclick="doBackup(this)">Jetzt sichern</button><a class="btn" href="#/backup">Cloud & Backup öffnen</a></div>
        </div>
      </div>
    </div>`;

  renderFillForm($("#quick-fill"), { onSaved: () => router() });
  $("#oil-ok").onclick = async () => {
    if (!(await ask({ title: "Ölstand OK", text: "Ölstand geprüft und in Ordnung – jetzt mit heutigem Datum eintragen?", ok: "Eintragen" }))) return;
    try { await api("POST", "/api/maintenance", { ts: localIso(), kind: "oelstand_geprueft", operator: S.settings.default_operator }); toast("Ölstand OK eingetragen ✓"); router(); }
    catch (e) { toast(e.message, true); }
  };
}

/** Bestellinfo aus der Teileliste (erstes Teil der Kategorie mit Bestell-Nr.) */
function partLine(cat) {
  const p = (S.settings.parts || []).find((x) => x.category === cat && x.part_no) || (S.settings.parts || []).find((x) => x.category === cat);
  return p ? `<p class="small muted">Nachbestellen: ${esc(p.name)}${p.part_no ? ` · <b>Nr. ${esc(p.part_no)}</b>` : ""}${p.supplier ? ` · ${esc(p.supplier)}` : ""}</p>` : "";
}

function dueItem(d) {
  const pct = Math.min(100, Math.round(d.ratio * 100));
  const label = { ok: "OK", soon: "bald fällig", due: "FÄLLIG", never: "nie erfasst" }[d.status];
  const parts = [];
  if (d.interval_h) parts.push(d.hours_left >= 0 ? `noch ${fmtH(d.hours_left)} Laufzeit` : `${fmtH(-d.hours_left)} überfällig`);
  if (d.interval_d && d.days_left != null) parts.push(d.days_left >= 0 ? `bis ${fmtD(d.due_date)}` : `seit ${-d.days_left} Tagen überfällig`);
  return `<div class="due-item st-${d.status}">
    <div class="due-head"><span class="due-name">${esc(d.name)}</span><span class="pill ${d.status}">${label}</span></div>
    <div class="bar" role="img" aria-label="${pct}% des Intervalls verbraucht"><i style="width:${pct}%"></i></div>
    <div class="small muted">${parts.join(" · ")}${d.last_ts ? ` · zuletzt ${fmtD(d.last_ts)}` : ""}</div>
  </div>`;
}

// ------------------------------------------------------------------ Cloud-Anzeige
const utcLokal = (z) => (z ? localIso(new Date(z)) : null);
const veraltet = () => !sync.letzter || Date.now() - Date.parse(sync.letzter) > 24 * 36e5;

async function sicherungsStand() {
  const [l] = await lokaleSicherungen(), c = sync.sicherungen[0];
  const zeit = (n) => `${n.slice(11, 21)}T${n.slice(22, 24)}:${n.slice(24, 26)}`;
  return { lokal: l ? zeit(l.id) : null, cloud: c ? zeit(c.name) : null };
}

/** Hinweise oben auf der Seite – sie blockieren die Bedienung nie */
function cloudBanner() {
  const n = sync.offen, was = n ? `${n} Änderung${n > 1 ? "en" : ""} noch nicht in Google Drive. ` : "";
  const karte = (art, titel, txt, knopf) => `<div class="banner ${art}">${titel}<div class="small" style="font-weight:400;margin-top:4px">${txt}</div>${knopf || ""}</div>`;
  const klick = (t) => `<button class="small-btn" style="margin-top:8px" onclick="jetztAbgleichen(this)">${t}</button>`;
  if (neueVersion) return karte("warn", "Eine neue Version der App ist da.", "Speichere zuerst angefangene Eingaben.", `<button class="small-btn" style="margin-top:8px" onclick="location.reload()">Neu laden</button>`);
  if (!sync.verbunden) return karte("warn", "Daten liegen nur auf diesem Gerät.", "Mit Google Drive verbunden sind sie gesichert und auf PC und Handy gleich.", `<a class="btn small-btn" style="margin-top:8px" href="#/backup">Mit Google Drive verbinden</a>`);
  if (sync.laeuft) return "";
  if (!navigator.onLine) return n ? karte("warn", "Offline", `${was}Sie sind auf diesem Gerät gespeichert und werden automatisch übertragen.`) : "";
  if (sync.fehler) return karte("warn", `⚠ Google Drive: ${esc(sync.fehler)}`, `${was}Du kannst normal weiterarbeiten. Die App versucht es alle 5 Minuten erneut.`, klick("Jetzt erneut versuchen"));
  if (sync.brauchtAnmeldung && (n || veraltet())) return karte("warn", "Google-Anmeldung abgelaufen", `${was}Google verlangt nach etwa einer Stunde eine neue Anmeldung.`, klick("Anmelden & abgleichen"));
  if (sync.sicherungFehler) return karte("warn", "⚠ Sicherungskopie in Drive fehlgeschlagen", `${esc(sync.sicherungFehler)} Die Daten selbst sind abgeglichen.`, klick("Erneut versuchen"));
  return "";
}

function cloudPill() {
  if (!sync.verbunden) return ["nicht verbunden", "never"];
  if (sync.laeuft) return ["gleicht ab …", "never"];
  if (!navigator.onLine) return ["offline", "never"];
  if (sync.fehler) return ["Fehler", "due"];
  if (sync.offen) return [`${sync.offen} offen`, "soon"];
  if (sync.brauchtAnmeldung) return ["Anmeldung nötig", "soon"];
  return ["aktuell", "ok"];
}

function cloudKurz() {
  const [t, c] = cloudPill();
  return `<p class="small">Google Drive: <span class="pill ${c}">${t}</span>${sync.letzter ? ` · Stand ${fmtDT(utcLokal(sync.letzter))}` : ""}<br>
    Letzte Sicherungskopie: <b>${S.backup.cloud ? fmtDT(S.backup.cloud) + " (Google Drive)" : S.backup.lokal ? fmtDT(S.backup.lokal) + " (dieses Gerät)" : "noch keine"}</b></p>`;
}

async function zeigeCloud() {
  const [t, c] = cloudPill(), chip = $("#cloud-chip");
  chip.className = "cloud " + c; $("span", chip).textContent = { ok: "☁ ✓", soon: "☁ ⏳", due: "☁ ⚠", never: sync.laeuft ? "☁ …" : "☁ –" }[c]; chip.title = `Google Drive: ${t}`;
  if (!S) return;
  S.backup = await sicherungsStand();
  if ($("#bk-banner")) $("#bk-banner").innerHTML = cloudBanner();
  if ($("#bk-card")) $("#bk-card").innerHTML = cloudKurz();
}

async function jetztAbgleichen(btn) {
  btn.disabled = true;
  try { await abgleichen({ ausKlick: true }); toast("Alles in Google Drive ✓"); }
  catch (e) { toast(e.message, true); }
  btn.disabled = false;
  if ($("#bk-list")) router();
}
window.jetztAbgleichen = jetztAbgleichen;

async function doBackup(btn) {
  btn.disabled = true;
  try {
    await lokaleSicherung("manuell");
    if (!sync.verbunden) toast("Auf diesem Gerät gesichert ✓ (Google Drive ist nicht verbunden)");
    else {
      try { await abgleichen({ ausKlick: true, sicherung: true }); toast("Gesichert auf diesem Gerät und in Google Drive ✓"); }
      catch (e) { toast(`Auf diesem Gerät gesichert, aber nicht in Google Drive: ${e.message}`, true); }
    }
    router();
  } catch (e) { toast(e.message, true); btn.disabled = false; }
}
window.doBackup = doBackup;

function herunterladen(name, inhalt, typ) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([inhalt], { type: typ })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-export]");
  if (!el) return;
  e.preventDefault();
  try { herunterladen(...(await exportieren(el.dataset.export, el.dataset.year || "")), "text/csv;charset=utf-8"); } catch (err) { toast(err.message, true); }
});

// ------------------------------------------------------------------ Füllung (Detailseite / Bearbeiten)
async function fillPage(id) {
  const edit = id ? await api("GET", `/api/fills/${id}`) : null;
  view.innerHTML = `${datalists()}${edit ? `<div class="banner warn">Änderungen werden im Änderungsprotokoll festgehalten.</div>` : ""}<div id="ff"></div>`;
  renderFillForm($("#ff"), { fill: edit, full: true, onSaved: () => (location.hash = edit ? "#/logbuch" : "#/") });
}

// ------------------------------------------------------------------ Wartung
async function maintForm(id, params) {
  let edit = null;
  if (id) edit = (await api("GET", "/api/maintenance")).find((m) => m.id === id);
  const m = edit || { ts: localIso(), kind: params?.get("kind") || "oel_nachfuellen", operator: S.settings.default_operator };

  view.innerHTML = `
    ${datalists()}
    ${edit ? `<div class="banner warn">Eintrag vom ${fmtD(edit.ts)} bearbeiten – Änderungen werden protokolliert.</div>` : ""}
    <form class="card" id="m-form" autocomplete="off">
      <h2>${edit ? "Wartung bearbeiten" : "Wartung / Öl / Filter erfassen"}</h2>
      <div class="field"><label>Art</label>
        <select name="kind">${S.settings.kinds.map((k) => `<option value="${esc(k.key)}" ${k.key === m.kind ? "selected" : ""}>${esc(k.name)}</option>`).join("")}</select>
        <div class="small muted" id="kind-hint" style="margin-top:4px"></div>
      </div>
      <div class="field"><label>Datum / Uhrzeit</label><input type="datetime-local" name="ts" value="${esc(m.ts)}" required></div>
      <div class="row f-amount">
        <div class="field"><label>Menge (ml, optional)</label><input name="amount_ml" inputmode="decimal" value="${esc(m.amount_ml ?? "")}"></div>
        <div class="field"><label>Ölsorte</label><input name="part_no_oil" value="${esc(m.part_no ?? "")}"></div>
      </div>
      <div class="row f-weight">
        <div class="field f-wold"><label>Gewicht alte Patrone (g)</label><input name="weight_old_g" inputmode="decimal" value="${esc(m.weight_old_g ?? "")}"></div>
        <div class="field"><label class="l-wnew">Gewicht neue Patrone (g)</label><input name="weight_new_g" inputmode="decimal" value="${esc(m.weight_new_g ?? "")}"></div>
      </div>
      <div class="small muted f-weight-hint" style="margin:-4px 0 10px"></div>
      <div class="row f-generic">
        <div class="field"><label>Teil / Bestell-Nr. / Werkstatt</label><input name="part_no" value="${esc(m.part_no ?? "")}"></div>
        <div class="field"><label>Kosten (€)</label><input name="cost" inputmode="decimal" value="${esc(m.cost ?? "")}"></div>
      </div>
      <div class="field"><label>Durchgeführt von</label><input name="operator" list="dl-ops" value="${esc(m.operator)}"></div>
      <div class="field"><label>Bemerkungen</label><textarea name="notes">${esc(m.notes)}</textarea></div>
      <button class="primary big" type="submit">${edit ? "Änderungen speichern" : "Speichern"}</button>
      ${edit ? `<button type="button" class="big" style="margin-top:8px" onclick="history.back()">Abbrechen</button>` : ""}
    </form>`;

  const form = $("#m-form");
  const upd = () => {
    const k = kindOf(form.kind.value);
    const iv = [k.interval_h ? `alle ${nf0(k.interval_h)} h Laufzeit` : "", k.interval_d ? `alle ${k.interval_d} Tage` : ""].filter(Boolean).join(" bzw. ");
    $("#kind-hint").textContent = [iv && `Intervall: ${iv}`, k.hint].filter(Boolean).join(" · ");
    const fl = k.fields || "";
    $(".f-amount", form).hidden = fl !== "amount";
    $(".f-weight", form).hidden = !fl.startsWith("weight");
    $(".f-wold", form).hidden = fl === "weight1";
    $(".l-wnew", form).textContent = fl === "weight1" ? "Gewicht Patrone (g)" : "Gewicht neue Patrone (g)";
    $(".f-generic", form).hidden = fl === "amount";
    if (fl === "amount" && !form.part_no_oil.value && S.settings.oil_type) form.part_no_oil.value = S.settings.oil_type;
    const wh = $(".f-weight-hint", form);
    wh.textContent = "";
    if (fl === "weight1" && S.filter?.new_weight_g) {
      const w = parseNum(form.weight_new_g.value), lim = S.filter.new_weight_g + 14;
      wh.textContent = `Neugewicht ${nf(S.filter.new_weight_g, 1)} g · gesättigt ab ca. ${nf(lim, 1)} g` + (w ? ` · aktuell +${nf(w - S.filter.new_weight_g, 1)} g${w >= lim ? " → WECHSELN" : ""}` : "");
    }
  };
  form.kind.onchange = upd;
  form.weight_new_g.oninput = upd;
  upd();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    const fl = kindOf(body.kind).fields || "";
    if (fl === "amount") body.part_no = body.part_no_oil;
    if (fl !== "amount") body.amount_ml = "";
    if (!fl.startsWith("weight")) { body.weight_old_g = ""; body.weight_new_g = ""; }
    if (fl === "weight1") body.weight_old_g = "";
    delete body.part_no_oil;
    try {
      if (edit) await api("PUT", `/api/maintenance/${edit.id}`, body);
      else await api("POST", "/api/maintenance", body);
      toast("Gespeichert ✓");
      location.hash = edit ? "#/logbuch?tab=wartung" : "#/";
    } catch (err) { toast(err.message, true); }
  };
}

// ------------------------------------------------------------------ Logbuch
async function logbook(_, params) {
  const tab = params?.get("tab") === "wartung" ? "wartung" : "fuellungen";
  const year = params?.get("year") ?? "";
  const years = [...new Set([String(new Date().getFullYear()), ...S.years])].sort().reverse();
  const entity = tab === "wartung" ? "maintenance" : "fill";

  view.innerHTML = `
    <div class="card">
      <div class="no-print">
        <div class="seg"><button data-t="fuellungen" class="${tab === "fuellungen" ? "on" : ""}">Füllungen</button><button data-t="wartung" class="${tab === "wartung" ? "on" : ""}">Wartung, Öl & Filter</button></div>
        <div class="filters">
          <select id="f-year"><option value="">Alle Jahre</option>${years.map((y) => `<option ${y === year ? "selected" : ""}>${y}</option>`).join("")}</select>
          <input id="f-q" type="search" placeholder="Suchen (Flasche, Bemerkung …)">
        </div>
        <div class="actions" style="margin-bottom:8px">
          <button data-export="${tab === "wartung" ? "wartung" : "fuellungen"}" data-year="${esc(year)}">⬇ CSV (Excel)</button>
          <button onclick="window.print()">🖨 Drucken / PDF</button>
          <button id="sel-toggle">☑ Auswählen</button>
        </div>
        <div class="selbar" hidden>
          <span id="sel-count">0 ausgewählt</span>
          <button id="sel-all" class="small-btn">alle sichtbaren</button>
          <button id="sel-del" class="danger-solid small-btn" disabled>🗑 Löschen</button>
        </div>
      </div>
      <div class="print-only"><h2>${esc(S.settings.compressor_name)} ${S.settings.serial_no ? "· SN " + esc(S.settings.serial_no) : ""} – ${tab === "wartung" ? "Wartungsprotokoll" : "Füllprotokoll"} ${year || "gesamt"}</h2></div>
      <div id="list"><p class="muted">Lade …</p></div>
    </div>`;

  $$(".seg button").forEach((b) => (b.onclick = () => (location.hash = `#/logbuch?tab=${b.dataset.t}&year=${$("#f-year").value}`)));
  $("#f-year").onchange = (e) => (location.hash = `#/logbuch?tab=${tab}&year=${e.target.value}`);

  const rows = await api("GET", `/api/${tab === "wartung" ? "maintenance" : "fills"}${year ? "?year=" + year : ""}`);
  let selecting = false;
  const sel = new Set();
  const updSel = () => {
    $("#sel-count").textContent = `${sel.size} ausgewählt`;
    $("#sel-del").disabled = !sel.size;
    $$("#list .entry").forEach((el) => {
      el.classList.toggle("selected", sel.has(el.dataset.id));
      const cb = $(".sel", el); if (cb) cb.checked = sel.has(el.dataset.id);
    });
  };
  const visible = () => {
    const q = $("#f-q").value.toLowerCase().trim();
    return q ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q) || kindName(r.kind || "").toLowerCase().includes(q)) : rows;
  };
  const render = () => {
    $("#list").innerHTML = (tab === "wartung" ? maintList(visible()) : fillList(visible())) || `<p class="muted">Keine Einträge.</p>`;
    $("#list").classList.toggle("selecting", selecting);
    $$("#list .entry").forEach((el) => {
      el.insertAdjacentHTML("afterbegin", `<input type="checkbox" class="sel" aria-label="Eintrag auswählen" tabindex="-1">`);
      el.onclick = () => {
        const id = el.dataset.id;
        if (selecting) { sel.has(id) ? sel.delete(id) : sel.add(id); updSel(); }
        else entryDialog(tab, rows.find((r) => r.id === id));
      };
    });
    updSel();
  };
  $("#f-q").oninput = render;
  $("#sel-toggle").onclick = () => {
    selecting = !selecting; sel.clear();
    $(".selbar").hidden = !selecting;
    $("#sel-toggle").textContent = selecting ? "✕ Auswahl beenden" : "☑ Auswählen";
    render();
  };
  $("#sel-all").onclick = () => { visible().forEach((r) => sel.add(r.id)); updSel(); };
  $("#sel-del").onclick = () => deleteEntries(entity, [...sel], rows);
  render();
}

async function deleteEntries(entity, ids, rows) {
  const list = rows.filter((r) => ids.includes(r.id));
  const many = ids.length > 1;
  const label = entity === "fill" ? (many ? "Füllungen" : "Füllung") : (many ? "Wartungseinträge" : "Wartungseintrag");
  const preview = list.slice(0, 8).map((r) => `<li>${entity === "fill" ? `${fmtDW(r.ts)} · ${r.start}–${r.end} · ${fmtMin(r.runtime_min)}` : `${fmtD(r.ts)} · ${esc(kindName(r.kind))}`}</li>`).join("")
    + (list.length > 8 ? `<li>… und ${list.length - 8} weitere</li>` : "");
  const linked = entity === "fill" ? list.reduce((a, r) => a + Object.keys(r.activities || {}).length, 0) : 0;
  const okd = await ask({
    title: `${ids.length} ${label} löschen?`,
    text: `<ul style="margin:0 0 10px;padding-left:18px">${preview}</ul>
      ${linked ? `Die zugehörigen Tätigkeiten (${linked}× Öl/Filter) werden mit gelöscht.<br>` : ""}
      Gelöschte Einträge verschwinden auf allen Geräten aus Logbuch und Auswertung. Zurückholen kannst du sie unter „Cloud & Backup“.
      <br><b>Für echte Fehleinträge im Protokoll besser „Stornieren“ verwenden.</b>`,
    ok: "Löschen", danger: true,
  });
  if (!okd) return;
  try { const r = await api("POST", "/api/delete", { entity, ids }); toast(`${r.deleted} gelöscht ✓`); router(); }
  catch (e) { toast(e.message, true); }
}

const cylShort = (c) => [c.cylinder_no, c.volume_l ? nf0(c.volume_l) + " l" : "", c.pressure_bar ? nf0(c.pressure_bar) + " bar" : ""].filter(Boolean).join(" ");

/** Kurzlabels der Tätigkeiten einer Füllung */
function actBadges(acts) {
  const a = acts || {}, out = [];
  if (a.oelstand_geprueft) out.push("Ölstand OK");
  if (a.oel_nachfuellen) out.push(`Öl nachgefüllt${a.oel_nachfuellen.amount_ml ? " " + nf0(a.oel_nachfuellen.amount_ml) + " ml" : ""}`);
  if (a.filterpatrone) out.push(`Filter gewechselt${a.filterpatrone.weight_new_g ? " (" + nf(a.filterpatrone.weight_new_g, 0) + " g)" : ""}`);
  return out;
}

function fillList(rows) {
  if (!rows.length) return "";
  const act = rows.filter((r) => !r.voided);
  const sumM = act.reduce((a, r) => a + r.runtime_min, 0), sumC = act.reduce((a, r) => a + r.cylinders.length, 0);
  const screen = `<p class="small muted no-print">${act.length} Füllvorgänge · ${sumC} Flaschen · ${fmtMin(sumM)}</p><div class="no-print">` + rows.map((r) => `
    <div class="entry ${r.voided ? "voided" : ""}" data-id="${esc(r.id)}">
      <div class="eb">
      <div class="h"><span>${fmtDW(r.ts)} · ${r.start}–${r.end}</span><span class="num">${fmtMin(r.runtime_min)}</span></div>
      <div class="d">${r.cylinders.map((c) => esc(cylShort(c)) + (c.test_ok ? "" : ' <span class="pill due">Prüfung?</span>')).join(" · ") || "–"}
        ${actBadges(r.activities).map((b) => ` <span class="pill act">${b}</span>`).join("")}
        ${r.voided ? `<br><span class="pill void">STORNIERT</span> ${esc(r.void_reason)}` : ""}${r.notes ? `<br>${esc(r.notes)}` : ""}</div>
      </div>
    </div>`).join("") + "</div>";
  const print = `<table class="print-only"><thead><tr><th>#</th><th>Datum</th><th>Start</th><th>Ende</th><th>Laufzeit</th><th>Flaschen</th><th>Tätigkeiten</th><th>Bemerkung</th></tr></thead><tbody>
    ${rows.slice().reverse().map((r, i) => `<tr style="${r.voided ? "text-decoration:line-through" : ""}"><td>${i + 1}</td><td>${fmtD(r.ts)}</td><td>${r.start}</td><td>${r.end}</td><td>${fmtMin(r.runtime_min)}</td>
      <td>${r.cylinders.map((c) => esc(cylShort(c))).join("<br>")}</td><td>${actBadges(r.activities).join("<br>")}</td><td>${esc(r.notes)}${r.voided ? " STORNO: " + esc(r.void_reason) : ""}</td></tr>`).join("")}
    </tbody></table><p class="print-only small">Summe: ${act.length} Füllvorgänge, ${sumC} Flaschen, ${fmtMin(sumM)} · gedruckt ${fmtDT(localIso())}</p>`;
  return screen + print;
}

function maintDetail(r) {
  return [r.amount_ml ? `${nf0(r.amount_ml)} ml` : "", r.weight_old_g ? `alt ${nf(r.weight_old_g, 1)} g` : "",
    r.weight_new_g ? `${kindOf(r.kind).fields === "weight1" ? "" : "neu "}${nf(r.weight_new_g, 1)} g` : "",
    r.part_no || "", r.cost ? nf(r.cost, 2) + " €" : "", r.operator || ""].filter(Boolean).map(esc).join(" · ");
}

function maintList(rows) {
  if (!rows.length) return "";
  const screen = `<div class="no-print">` + rows.map((r) => `
    <div class="entry ${r.voided ? "voided" : ""}" data-id="${esc(r.id)}">
      <div class="eb">
      <div class="h"><span>${esc(kindName(r.kind))}</span><span class="small muted num">bei ${nf(r.hours, 1)} h</span></div>
      <div class="d">${fmtDW(r.ts)}${maintDetail(r) ? " · " + maintDetail(r) : ""}${r.fill_id ? ` <span class="pill act">bei Füllung</span>` : ""}
        ${r.voided ? `<br><span class="pill void">STORNIERT</span> ${esc(r.void_reason)}` : ""}${r.notes ? `<br>${esc(r.notes)}` : ""}</div>
      </div>
    </div>`).join("") + "</div>";
  const print = `<table class="print-only"><thead><tr><th>#</th><th>Datum</th><th>Betriebsstd.</th><th>Art</th><th>Details</th><th>Bemerkung</th></tr></thead><tbody>
    ${rows.slice().reverse().map((r, i) => `<tr style="${r.voided ? "text-decoration:line-through" : ""}"><td>${i + 1}</td><td>${fmtD(r.ts)}</td><td>${nf(r.hours, 1)}</td><td>${esc(kindName(r.kind))}</td>
      <td>${maintDetail(r)}</td><td>${esc(r.notes)}${r.voided ? " STORNO: " + esc(r.void_reason) : ""}</td></tr>`).join("")}
    </tbody></table>`;
  return screen + print;
}

function entryDialog(tab, r) {
  const isFill = tab !== "wartung";
  const entity = isFill ? "fills" : "maintenance";
  const acts = isFill ? actBadges(r.activities) : [];
  const body = isFill
    ? `<p><b>${fmtDW(r.ts)}</b><br>${r.start} – ${r.end} · Laufzeit <b>${fmtMin(r.runtime_min)}</b></p>
       ${r.cylinders.length ? `<table><tr><th>Flasche</th><th>Eigentümer</th><th>Vol.</th><th>Druck</th><th>Gas</th></tr>
       ${r.cylinders.map((c) => `<tr><td>${esc(c.cylinder_no)}</td><td>${esc(c.owner)}</td><td>${c.volume_l ?? ""}</td><td>${c.pressure_bar ?? ""}</td><td>${esc(c.gas)}${c.test_ok ? "" : " ⚠"}</td></tr>`).join("")}</table>` : ""}
       ${acts.length ? `<p>Tätigkeiten: ${acts.map((b) => `<span class="pill act">${b}</span>`).join(" ")}</p>` : ""}
       <p class="small">${r.operator ? `Bediener: ${esc(r.operator)} · ` : ""}Kondensat: ${r.condensate_drained ? "ja" : "nein"}</p>`
    : `<p><b>${esc(kindName(r.kind))}</b><br>${fmtDW(r.ts)} ${r.ts.slice(11, 16)} · bei ${nf(r.hours, 2)} Betriebsstunden</p>
       <p class="small">${maintDetail(r)}</p>${r.fill_id ? `<p class="small muted">Gehört zu einer Füllung – ändern am besten dort über die Häkchen.</p>` : ""}`;
  const meta = `${r.notes ? `<p>${esc(r.notes)}</p>` : ""}${r.voided ? `<div class="banner err">Storniert: ${esc(r.void_reason)}</div>` : ""}
    <p class="small muted">Erstellt ${fmtDT(r.created_at)}${r.updated_at !== r.created_at ? ` · geändert ${fmtDT(r.updated_at)}` : ""}</p>`;
  dialog(isFill ? "Füllvorgang" : "Wartung", body + meta, [
    { label: "🗑 Löschen", cls: "danger", onClick: () => { deleteEntries(isFill ? "fill" : "maintenance", [r.id], [r]); } },
    r.voided
      ? { label: "Storno aufheben", onClick: async () => {
          try { await api("POST", `/api/${entity}/${r.id}/void`, { voided: false }); toast("Storno aufgehoben ✓"); router(); }
          catch (e) { toast(e.message, true); return false; }
        } }
      : { label: "Stornieren", onClick: async () => {
          const reason = await ask({ title: "Eintrag stornieren", text: "Der Eintrag bleibt durchgestrichen im Protokoll sichtbar, zählt aber nicht mehr mit.<br>Grund der Stornierung:", input: "", placeholder: "z.B. Doppelt erfasst", ok: "Stornieren" });
          if (!reason) return false;
          try { await api("POST", `/api/${entity}/${r.id}/void`, { voided: true, reason }); toast("Storniert ✓"); router(); }
          catch (e) { toast(e.message, true); return false; }
        } },
    { label: "Bearbeiten", cls: "primary", onClick: () => { location.hash = isFill ? `#/fuellung/${r.id}` : `#/wartung/${r.id}`; } },
  ]);
}

// ------------------------------------------------------------------ Auswertung
async function reportView(_, params) {
  const year = params?.get("year") ?? String(new Date().getFullYear());
  const years = [...new Set([String(new Date().getFullYear()), ...S.years])].sort().reverse();
  const rep = await api("GET", `/api/report${year ? "?year=" + year : ""}`);
  const label = (p) => year ? MON[Number(p.slice(5, 7)) - 1] : p;
  const T = rep.total || {};

  view.innerHTML = `
    <div class="card">
      <div class="no-print filters" style="grid-template-columns:1fr auto">
        <select id="r-year"><option value="">Alle Jahre (jahresweise)</option>${years.map((y) => `<option value="${y}" ${y === year ? "selected" : ""}>${y} (monatsweise)</option>`).join("")}</select>
        <button onclick="window.print()">🖨</button>
      </div>
      <h2>${year ? `Auswertung ${year}` : "Auswertung nach Jahren"}</h2>
      <div class="kpis" style="margin-top:8px">
        <div class="kpi"><div class="v">${fmtMin(T.runtime_min || 0)}</div><div class="l">Laufzeit</div></div>
        <div class="kpi"><div class="v">${nf0(T.fills || 0)}</div><div class="l">Füllvorgänge</div></div>
        <div class="kpi"><div class="v">${nf0(T.cylinders || 0)}</div><div class="l">Flaschen · ${nf0(T.liters || 0)} l</div></div>
        <div class="kpi"><div class="v">${nf0(T.oil_topups || 0)}×</div><div class="l">Öl nachgefüllt${T.oil_ml ? ` · ${nf0(T.oil_ml)} ml` : ""}</div></div>
      </div>
      <h3>Laufzeit pro ${year ? "Monat" : "Jahr"} (Stunden)</h3>
      ${barChart(rep.rows.map((r) => ({ label: label(r.period), value: r.runtime_min / 60, tip: `${year ? MON[Number(r.period.slice(5, 7)) - 1] + " " + year : r.period}: ${fmtMin(r.runtime_min)} · ${r.fills} Füllvorgänge · ${r.cylinders} Flaschen`, key: r.period })))}
      <div style="overflow-x:auto;margin-top:14px">
      <table class="report">
        <thead><tr><th>${year ? "Monat" : "Jahr"}</th><th class="r">Füllungen</th><th class="r">Flaschen</th><th class="r">Laufzeit</th><th class="r">Ø/Füllung</th><th class="r">Luft m³*</th><th class="r">Öl nachgef.</th><th class="r">Wartungen</th></tr></thead>
        <tbody>${rep.rows.map((r) => `<tr class="${r.fills || r.maintenance || r.oil_topups ? "" : "empty"}" ${year ? "" : `data-y="${r.period}"`}>
          <td>${year ? MON[Number(r.period.slice(5, 7)) - 1] : `<a href="#/auswertung?year=${r.period}">${r.period}</a>`}</td>
          <td class="r">${r.fills || "–"}</td><td class="r">${r.cylinders || "–"}</td><td class="r">${r.runtime_min ? fmtMin(r.runtime_min) : "–"}</td>
          <td class="r">${r.fills ? fmtMin(r.runtime_min / r.fills) : "–"}</td><td class="r">${r.air_l ? nf(r.air_l / 1000, 1) : "–"}</td>
          <td class="r">${r.oil_topups ? r.oil_topups + "×" : "–"}</td><td class="r">${r.maintenance || "–"}</td></tr>`).join("")}</tbody>
        <tfoot><tr><th>Summe</th><th class="r">${T.fills || 0}</th><th class="r">${T.cylinders || 0}</th><th class="r">${fmtMin(T.runtime_min || 0)}</th>
          <th class="r">${T.fills ? fmtMin(T.runtime_min / T.fills) : "–"}</th><th class="r">${T.air_l ? nf(T.air_l / 1000, 1) : "–"}</th><th class="r">${T.oil_topups || 0}×</th><th class="r">${T.maintenance || 0}</th></tr></tfoot>
      </table></div>
      <p class="small muted">* Luftmenge = Flaschenvolumen × Fülldruck, nur für Flaschen mit erfasstem Druck. Laufzeit zählt ab der Startzeit des Füllvorgangs.</p>
    </div>`;
  $("#r-year").onchange = (e) => (location.hash = `#/auswertung?year=${e.target.value}`);
  bindChart(year);
}

/** Einfaches Säulendiagramm (eine Reihe), SVG, mit Tooltip */
function barChart(items) {
  if (!items.length) return `<p class="muted">Keine Daten.</p>`;
  const W = Math.round(Math.max(300, Math.min(900, view.clientWidth - 34))), H = 190, padL = 30, padB = 22, padT = 8;
  const max = Math.max(1, ...items.map((i) => i.value));
  const step = max > 8 ? Math.ceil(max / 4) : max > 2 ? 1 : 0.5;
  const top = Math.ceil(max / step) * step;
  const iw = (W - padL) / items.length, bw = Math.min(36, iw * 0.62);
  const y = (v) => padT + (H - padT - padB) * (1 - v / top);
  let grid = "";
  for (let v = 0; v <= top + 1e-9; v += step) grid += `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${padL - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${nf(v, step < 1 ? 1 : 0)}</text>`;
  const bars = items.map((it, i) => {
    const x = padL + i * iw + (iw - bw) / 2, h = Math.max(0, y(0) - y(it.value)), r = Math.min(4, h / 2, bw / 2);
    const path = h > 0 ? `M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + bw - r} Q${x + bw},${y(0) - h} ${x + bw},${y(0) - h + r} V${y(0)} Z` : "";
    return `<g class="b" data-tip="${esc(it.tip)}" data-key="${esc(it.key)}">
      <rect x="${padL + i * iw}" y="${padT}" width="${iw}" height="${H - padT - padB}" fill="transparent"/>
      ${path ? `<path d="${path}" class="bar-fill"/>` : ""}
      <text x="${padL + i * iw + iw / 2}" y="${H - 6}" class="ax" text-anchor="middle">${esc(it.label)}</text></g>`;
  }).join("");
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Laufzeit in Stunden">${grid}${bars}</svg><div class="tip" hidden></div></div>`;
}

function bindChart(year) {
  const ch = $(".chart"); if (!ch) return;
  const tip = $(".tip", ch);
  $$(".b", ch).forEach((g) => {
    const show = (e) => {
      tip.hidden = false; tip.textContent = g.dataset.tip;
      const r = ch.getBoundingClientRect(), x = (e.touches?.[0] || e).clientX - r.left;
      tip.style.left = Math.min(Math.max(8, x - tip.offsetWidth / 2), r.width - tip.offsetWidth - 8) + "px";
      $$(".b", ch).forEach((o) => o.classList.toggle("dim", o !== g));
    };
    g.addEventListener("mousemove", show);
    g.addEventListener("touchstart", show, { passive: true });
    if (!year) { g.style.cursor = "pointer"; g.addEventListener("click", () => (location.hash = `#/auswertung?year=${g.dataset.key}`)); }
  });
  ch.addEventListener("mouseleave", () => { tip.hidden = true; $$(".b", ch).forEach((o) => o.classList.remove("dim")); });
}

// ------------------------------------------------------------------ Einstellungen
const PART_CATS = ["Filterpatrone", "Öl", "Ansaugfilter", "Keilriemen", "Schmierstoff", "Dichtungen / O-Ringe", "Sonstiges"];

function partRow(p = {}) {
  const cats = PART_CATS.includes(p.category) || !p.category ? PART_CATS : [...PART_CATS, p.category];
  return `<div class="part">
    <button type="button" class="rm" title="Teil entfernen" aria-label="Teil entfernen">✕</button>
    <div class="row">
      <div class="field"><label>Kategorie</label><select data-f="category">${cats.map((c) => `<option ${c === (p.category || "Sonstiges") ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
      <div class="field"><label>Bezeichnung</label><input data-f="name" value="${esc(p.name)}"></div>
    </div>
    <div class="row three">
      <div class="field"><label>Bestell-Nr.</label><input data-f="part_no" value="${esc(p.part_no)}"></div>
      <div class="field"><label>Packung / Menge</label><input data-f="pack" value="${esc(p.pack)}"></div>
      <div class="field"><label>Preis (€)</label><input data-f="price" inputmode="decimal" value="${esc(p.price ?? "")}"></div>
    </div>
    <div class="row">
      <div class="field"><label>Lieferant / Händler</label><input data-f="supplier" value="${esc(p.supplier)}"></div>
      <div class="field"><label>Notiz</label><input data-f="notes" value="${esc(p.notes)}"></div>
    </div>
  </div>`;
}

async function settingsView() {
  const s = S.settings;
  view.innerHTML = `
    <form class="card" id="c-form" autocomplete="off">
      <h2>Kompressor</h2>
      <div class="row">
        <div class="field"><label>Hersteller</label><input name="manufacturer" value="${esc(s.manufacturer)}"></div>
        <div class="field"><label>Typ / Modell</label><input name="model" value="${esc(s.model)}"></div>
      </div>
      <div class="row">
        <div class="field"><label>Name (Anzeige oben)</label><input name="compressor_name" value="${esc(s.compressor_name)}"></div>
        <div class="field"><label>Seriennummer</label><input name="serial_no" value="${esc(s.serial_no)}"></div>
      </div>
      <div class="row three">
        <div class="field"><label>Baujahr</label><input name="build_year" value="${esc(s.build_year)}"></div>
        <div class="field"><label>Inbetriebnahme</label><input type="date" name="commission_date" value="${esc(s.commission_date)}"></div>
        <div class="field"><label>Std. vor Aufzeichnung</label><input name="base_hours" inputmode="decimal" value="${esc(s.base_hours)}"></div>
      </div>
      <div class="row">
        <div class="field"><label>Aktuelle Ölsorte</label><input name="oil_type" value="${esc(s.oil_type)}" placeholder="z.B. BAUER Kompressoröl (synthetisch)"></div>
        <div class="field"><label>Werkstatt / Service-Kontakt</label><input name="service_contact" value="${esc(s.service_contact)}" placeholder="Name, Telefon"></div>
      </div>
      <p class="small muted">Betriebsstunden = Summe aller Laufzeiten + „Std. vor Aufzeichnung“ (falls bekannt).</p>

      <h2 style="margin-top:14px">Ersatzteile & Verbrauchsmaterial</h2>
      <p class="small muted">Für Nachbestellungen. Vorbelegt aus der Betriebsanleitung, die Öl-Bestellnummer steht in der BAUER-Ölliste. Die Nummern für Filter und Öl erscheinen auch auf der Startseite.</p>
      <div id="parts">${(s.parts || []).map(partRow).join("")}</div>
      <div class="actions">
        <button type="button" id="add-part">＋ Teil hinzufügen</button>
        <button type="button" id="print-parts">🖨 Bestellliste drucken</button>
      </div>
      <button class="primary big" type="submit" style="margin-top:14px">Kompressor & Teile speichern</button>
    </form>

    <div class="card" id="cyl-card">
      <h2>Flaschen</h2>
      <p class="small muted">Deine Flaschen erscheinen beim Erfassen als Schnellauswahl. Mit Prüfdatum warnt die Übersicht 60 Tage vorher.</p>
      <div style="overflow-x:auto"><table>
        <thead><tr><th>Name</th><th>Vol.</th><th>Material</th><th>Nächste Prüfung</th><th>Füllungen</th></tr></thead>
        <tbody>${S.cylinders.map((c) => `<tr class="cyl-row ${c.active ? "" : "inactive"}" data-id="${esc(c.id)}" style="cursor:pointer">
          <td><b>${esc(c.name)}</b>${c.active ? "" : ' <span class="pill never">ausgemustert</span>'}${c.owner ? `<br><span class="small muted">${esc(c.owner)}</span>` : ""}</td>
          <td>${c.volume_l ? nf0(c.volume_l) + " l" : "–"}</td><td>${esc(c.material || "–")}</td>
          <td>${c.test_due ? fmtD(c.test_due) : '<span class="muted">–</span>'}</td><td>${c.fill_count}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Noch keine Flaschen angelegt.</td></tr>`}</tbody>
      </table></div>
      <button id="add-cyl" style="margin-top:10px">＋ Flasche anlegen</button>
    </div>

    <form class="card" id="s-form" autocomplete="off">
      <h2>Erfassung</h2>
      <div class="row three">
        <div class="field"><label>Standard-Bediener</label><input name="default_operator" value="${esc(s.default_operator)}"></div>
        <div class="field"><label>Standard-Druck (bar)</label><input name="default_pressure_bar" inputmode="decimal" value="${esc(s.default_pressure_bar)}"></div>
        <div class="field"><label>Kondensat-Erinnerung (min)</label><input name="condensate_reminder_min" inputmode="decimal" value="${esc(s.condensate_reminder_min)}"></div>
      </div>
      <h2 style="margin-top:10px">Wartungsintervalle</h2>
      <p class="small muted">Vorbelegt nach der Betriebsanleitung Junior II – bitte mit deinem Wartungsheft abgleichen. Stunden = Kompressor-Laufzeit. Leer = kein Intervall.</p>
      <div style="overflow-x:auto"><table class="kinds-table"><thead><tr><th>Bezeichnung</th><th style="width:90px">alle h</th><th style="width:90px">alle Tage</th></tr></thead>
        <tbody>${s.kinds.map((k, i) => `<tr data-i="${i}"><td><input data-f="name" value="${esc(k.name)}"><div class="small muted">${esc(k.hint || "")}</div></td>
          <td><input data-f="interval_h" inputmode="decimal" value="${esc(k.interval_h ?? "")}"></td><td><input data-f="interval_d" inputmode="numeric" value="${esc(k.interval_d ?? "")}"></td></tr>`).join("")}</tbody></table></div>
      <button type="button" id="add-kind" style="margin-top:8px">＋ Wartungsart hinzufügen</button>
      <button class="primary big" type="submit" style="margin-top:14px">Erfassung & Intervalle speichern</button>
    </form>

    <div class="card">
      <h2>Cloud & Backup</h2>
      <div id="bk-card">${cloudKurz()}</div>
      <div class="actions"><a class="btn primary" href="#/backup">Cloud & Backup öffnen</a></div>
    </div>

    <div class="card">
      <h2>Export & Protokoll</h2>
      <div class="actions">
        <button data-export="fuellungen">⬇ Füllungen</button>
        <button data-export="wartung">⬇ Wartungen</button>
        <button data-export="flaschen">⬇ Flaschen</button>
        <button data-export="protokoll">⬇ Änderungsprotokoll</button>
        <button id="show-audit">Protokoll ansehen</button>
      </div>
      <p class="small muted">Jede Anlage, Änderung, Stornierung und Löschung wird mit Zeitstempel protokolliert.</p>
    </div>

    <div class="card">
      <h2>Auf dem Handy</h2>
      <p class="small">Diese Adresse im Handy öffnen: <b>${esc(location.origin + location.pathname)}</b><br>
      Dann „Zum Startbildschirm hinzufügen“ und unter „Cloud & Backup“ mit demselben Google-Konto verbinden. Danach funktioniert die App auch ohne Netz.</p>
      <p class="small muted">Version ${esc(VERSION)}</p>
    </div>`;

  $$(".cyl-row").forEach((tr) => (tr.onclick = () => cylDialog(S.cylinders.find((c) => c.id === tr.dataset.id))));
  $("#add-cyl").onclick = () => cylDialog(null);

  const cform = $("#c-form");
  const parts = $("#parts");
  parts.addEventListener("click", (e) => { if (e.target.closest(".rm")) e.target.closest(".part").remove(); });
  $("#add-part").onclick = () => { parts.insertAdjacentHTML("beforeend", partRow({ category: "Sonstiges" })); $$(".part", parts).at(-1).querySelector("[data-f=name]").focus(); };
  $("#print-parts").onclick = () => printParts(collectParts());
  cform.onsubmit = (e) => { e.preventDefault(); saveSettings({ ...Object.fromEntries(new FormData(cform)), parts: collectParts() }); };

  const form = $("#s-form");
  $("#add-kind").onclick = async () => {
    const name = await ask({ title: "Neue Wartungsart", text: "Name der neuen Wartungsart:", input: "" });
    if (!name) return;
    const key = name.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "_").slice(0, 30) + "_" + Date.now().toString(36).slice(-4);
    s.kinds.push({ key, name, interval_h: null, interval_d: null, hint: "" });
    saveSettings({ ...Object.fromEntries(new FormData(form)), kinds: collectKinds(form, s.kinds) });
  };
  form.onsubmit = (e) => { e.preventDefault(); saveSettings({ ...Object.fromEntries(new FormData(form)), kinds: collectKinds(form, s.kinds) }); };
  $("#show-audit").onclick = async () => {
    const rows = await api("GET", "/api/audit");
    const lbl = { create: "angelegt", update: "geändert", void: "storniert", unvoid: "Storno aufgehoben", import: "importiert", delete: "gelöscht", undelete: "zurückgeholt", restore: "wiederhergestellt" };
    const ent = { fill: "Füllung", maintenance: "Wartung", settings: "Einstellungen", cylinder: "Flasche", database: "Datenbank" };
    dialog("Änderungsprotokoll (letzte 300)", `<table><tr><th>Zeit</th><th>Aktion</th></tr>${rows.map((r) =>
      `<tr><td class="small">${fmtDT(r.ts)}</td><td>${ent[r.entity] || esc(r.entity)} ${lbl[r.action] || esc(r.action)}${r.geraet ? ` <span class="muted">· ${esc(r.geraet)}</span>` : ""}</td></tr>`).join("")}</table>`, [{ label: "Schließen" }]);
  };
}

function collectParts() {
  return $$("#parts .part").map((el) => Object.fromEntries($$("[data-f]", el).map((i) => [i.dataset.f, i.value])))
    .filter((p) => p.name || p.part_no);
}

function collectKinds(form, kinds) {
  $$(".kinds-table tbody tr", form).forEach((tr) => {
    const k = kinds[Number(tr.dataset.i)];
    $$("input", tr).forEach((inp) => (k[inp.dataset.f] = inp.value === "" ? null : inp.value));
  });
  return kinds;
}

function printParts(parts) {
  const s = S.settings;
  const w = window.open("", "_blank");
  if (!w) { toast("Bitte Pop-ups für diese Seite erlauben.", true); return; }
  w.document.write(`<!doctype html><meta charset="utf-8"><title>Bestellliste ${esc(s.compressor_name)}</title>
    <style>body{font:12pt system-ui,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}</style>
    <h2>Bestellliste – ${esc([s.manufacturer, s.model].filter(Boolean).join(" "))}${s.serial_no ? ` · SN ${esc(s.serial_no)}` : ""}</h2>
    ${s.service_contact ? `<p>Service: ${esc(s.service_contact)}</p>` : ""}
    <table><tr><th>Kategorie</th><th>Bezeichnung</th><th>Bestell-Nr.</th><th>Packung</th><th>Lieferant</th><th>Preis</th><th>Menge</th><th>Notiz</th></tr>
    ${parts.map((p) => `<tr><td>${esc(p.category)}</td><td>${esc(p.name)}</td><td><b>${esc(p.part_no)}</b></td><td>${esc(p.pack)}</td><td>${esc(p.supplier)}</td><td>${p.price ? esc(p.price) + " €" : ""}</td><td style="width:60px"></td><td>${esc(p.notes)}</td></tr>`).join("")}
    </table><p style="color:#666">Stand ${fmtD(isoDate())}</p><script>print()<\/script>`);
  w.document.close();
}

// ------------------------------------------------------------------ Cloud & Backup
async function backupView() {
  const [cur, lokal, muell] = await Promise.all([api("GET", "/api/current"), lokaleSicherungen(), api("GET", "/api/trash")]);
  const karte = new Map();
  const dazu = (name, x) => karte.set(name, { ...karte.get(name), ...x, name });
  sync.sicherungen.forEach((b) => dazu(b.name, { drive: b.id, info: b.info, size: b.size }));
  lokal.forEach((b) => dazu(b.id, { lokal: true, info: b.info, size: b.inhalt.length, grund: b.grund }));
  const liste = [...karte.values()].sort((a, b) => b.name.localeCompare(a.name));
  const zeit = (n) => `${n.slice(11, 21)}T${n.slice(22, 24)}:${n.slice(24, 26)}`;
  const l = links(), [pt, pc] = cloudPill();
  const infoText = (i) => i ? `${i.fills} Füllungen · ${i.maintenance} Wartungen${i.last_fill ? ` · letzte Füllung ${fmtD(i.last_fill)}` : ""}` : "";

  view.innerHTML = `
    <div id="bk-banner">${sync.verbunden ? cloudBanner() : ""}</div>
    <div class="card">
      <h2>Google Drive</h2>
      ${sync.verbunden ? `
        <p>Status: <span class="pill ${pc}">${pt}</span>${sync.letzter ? ` · abgeglichen ${fmtDT(utcLokal(sync.letzter))}` : ""}</p>
        <div class="actions">
          <button class="primary" onclick="jetztAbgleichen(this)">🔄 Jetzt abgleichen</button>
          ${l.ordner ? `<a class="btn" href="${esc(l.ordner)}" target="_blank" rel="noopener">📁 Ordner</a><a class="btn" href="${esc(l.tabelle)}" target="_blank" rel="noopener">📊 Tabelle</a>` : ""}
          <button id="g-aus">Trennen</button>
        </div>
        ${sync.geraete.length ? `<p class="small muted" style="margin-top:12px">Geräte: ${sync.geraete.map((g) => `${esc(g.name)}${g.ich ? " (dieses)" : ""}, ${fmtDT(utcLokal(g.zeit))}`).join(" · ")}</p>` : ""}
        <p class="small muted">Die Tabelle kannst du ansehen, bitte aber nicht von Hand ändern.</p>`
      : `<p>Verbinde das Logbuch mit deinem Google Drive. Dann sind die Daten gesichert und auf PC und Handy gleich. Die App sieht nur Dateien, die sie selbst angelegt hat.</p>
        <div class="field" ${getClientId() ? "hidden" : ""}><label>Google-Client-ID (dieselbe wie bei der Burgen-App)</label>
          <input id="g-id" value="${esc(getClientId())}" placeholder="….apps.googleusercontent.com" autocomplete="off" autocapitalize="off" spellcheck="false">
          <p class="small muted">Du findest sie in der Burgen-App unter „Daten“ → „Google Drive“.</p></div>
        <button class="primary big" id="g-an">Mit Google anmelden & verbinden</button>`}
    </div>

    <div class="card">
      <h2>Sicherungskopien</h2>
      <p class="small">Aktuell: <b>${cur.fills} Füllungen</b>, <b>${cur.maintenance} Wartungen</b></p>
      <div class="actions"><button class="primary" onclick="doBackup(this)">💾 Jetzt sichern</button><button id="dl">⬇ Als Datei speichern</button></div>
      <p class="small muted" style="margin-top:12px">Automatisch entsteht an jedem Tag mit Änderungen eine Kopie, sobald die App geöffnet ist, dazu eine vor jedem Löschen und Wiederherstellen.
        Auf diesem Gerät bleiben die letzten 10. In Google Drive bleiben alle der letzten 30 Tage, danach die neueste pro Monat.</p>
      <div class="bk-list" id="bk-list">${liste.map((b) => `<div class="bk-item">
          <div class="bk-main">
            <div><b class="num">${fmtDT(zeit(b.name))}</b> ${b.lokal ? '<span class="pill never">dieses Gerät</span>' : ""} ${b.drive ? '<span class="pill ok">Google Drive</span>' : ""}</div>
            <div class="small muted">${infoText(b.info)}${b.grund ? ` · ${esc(b.grund)}` : ""}</div>
          </div>
          <div class="bk-act"><button class="small-btn bk-dl" data-name="${esc(b.name)}" title="Herunterladen" aria-label="Herunterladen">⬇</button>
            <button class="small-btn restore" data-name="${esc(b.name)}">Wiederherstellen</button></div>
        </div>`).join("") || `<p class="muted">Noch keine Sicherungskopien.</p>`}</div>
    </div>

    <div class="card">
      <h2>Aus Datei wiederherstellen</h2>
      <p class="small">Sicherung (<code>kompressor_….json</code>) auswählen. Damit übernimmst du auch die Daten aus dem bisherigen Logbuch.</p>
      <input type="file" id="up-file" accept=".json,application/json">
      <button id="up-go" class="primary" style="margin-top:10px" disabled>Datei prüfen & wiederherstellen</button>
    </div>

    ${muell.length ? `<div class="card">
      <h2>Gelöschte Einträge</h2>
      <div class="bk-list">${muell.map((r, i) => `<div class="bk-item"><div class="bk-main"><b>${r.entity === "fill" ? `Füllung ${fmtD(r.ts)} · ${r.start}–${r.end}` : `${esc(kindName(r.kind))} ${fmtD(r.ts)}`}</b>
        <div class="small muted">gelöscht ${fmtDT(utcLokal(r.geloescht))}</div></div><div class="bk-act"><button class="small-btn undel" data-i="${i}">Zurückholen</button></div></div>`).join("")}</div>
    </div>` : ""}`;

  const an = $("#g-an");
  if (an) {
    ladeGoogle().catch(() => {}); // vorab laden, damit der Browser das Anmeldefenster nach dem Klick nicht blockiert
    an.onclick = async () => {
      const id = $("#g-id").value.trim();
      if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) { toast("Bitte die Client-ID eintragen. Sie endet auf .apps.googleusercontent.com", true); return; }
      setClientId(id); an.disabled = true; an.textContent = "Verbinde …";
      try { await verbinden(); toast("Mit Google Drive verbunden ✓"); } catch (e) { toast(e.message, true); }
      router();
    };
  }
  if ($("#g-aus")) $("#g-aus").onclick = async () => {
    if (await ask({ title: "Verbindung trennen?", text: "Die Daten bleiben auf diesem Gerät und in Google Drive. Sie werden aber nicht mehr abgeglichen.", ok: "Trennen" })) { trennen(); router(); }
  };

  const confirmRestore = (title, info) => ask({
    title,
    text: `<table class="small" style="margin-bottom:10px"><tr><th></th><th class="r">Sicherung</th><th class="r">Aktuell</th></tr>
      <tr><td>Füllungen</td><td class="r">${info.fills}</td><td class="r">${cur.fills}</td></tr>
      <tr><td>Wartungen</td><td class="r">${info.maintenance}</td><td class="r">${cur.maintenance}</td></tr>
      <tr><td>Letzte Füllung</td><td class="r">${fmtD(info.last_fill)}</td><td class="r">${fmtD(cur.last_fill)}</td></tr></table>
      Der aktuelle Stand wird <b>ersetzt</b>, nach dem Abgleich auch auf deinen anderen Geräten. Vorher wird er automatisch gesichert.`,
    ok: "Wiederherstellen", danger: true,
  });
  const holeInhalt = async (name) => {
    const loc = lokal.find((x) => x.id === name);
    return loc ? loc.inhalt : sicherungLaden(sync.sicherungen.find((x) => x.name === name).id);
  };
  const wiederher = async (btn, titel, quelle, lade) => {
    btn.disabled = true;
    try {
      const inhalt = await lade(), { info } = sicherungPruefen(inhalt);
      if (!(await confirmRestore(titel, info))) { btn.disabled = false; return; }
      await api("POST", "/api/restore", { inhalt, quelle });
      toast("Wiederhergestellt ✓"); router();
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
  $$(".restore").forEach((b) => (b.onclick = () => wiederher(b, `Stand vom ${fmtDT(zeit(b.dataset.name))} wiederherstellen?`, b.dataset.name, () => holeInhalt(b.dataset.name))));
  $$(".bk-dl").forEach((b) => (b.onclick = async () => { try { herunterladen(b.dataset.name, await holeInhalt(b.dataset.name), "application/json"); } catch (e) { toast(e.message, true); } }));
  $("#dl").onclick = async () => { const s = await sicherungBauen("Download"); herunterladen(s.name, s.inhalt, "application/json"); };
  const file = $("#up-file"), go = $("#up-go");
  file.onchange = () => (go.disabled = !file.files.length);
  go.onclick = () => { const f = file.files[0]; wiederher(go, `„${esc(f.name)}“ wiederherstellen?`, f.name, () => f.text()); };
  $$(".undel").forEach((b) => (b.onclick = async () => {
    const r = muell[b.dataset.i];
    try { await api("POST", "/api/undelete", { entity: r.entity, id: r.id }); toast("Zurückgeholt ✓"); router(); } catch (e) { toast(e.message, true); }
  }));
}

function cylDialog(c) {
  const v = c || { active: 1 };
  dialog(c ? `Flasche „${c.name}“` : "Neue Flasche", `
    <form id="cyl-form" autocomplete="off">
      <div class="row"><div class="field"><label>Name / Kennung</label><input name="name" value="${esc(v.name)}" required></div>
        <div class="field"><label>Volumen (l)</label><input name="volume_l" inputmode="decimal" value="${esc(v.volume_l ?? "")}"></div></div>
      <div class="row"><div class="field"><label>Material</label><select name="material">${["", "Stahl", "Alu", "Composite"].map((m) => `<option ${(v.material || "") === m ? "selected" : ""}>${m}</option>`).join("")}${v.material && !["Stahl", "Alu", "Composite"].includes(v.material) ? `<option selected>${esc(v.material)}</option>` : ""}</select></div>
        <div class="field"><label>Eigentümer</label><input name="owner" value="${esc(v.owner)}"></div></div>
      <div class="field"><label>Nächste Prüfung (TÜV)</label><input type="date" name="test_due" value="${esc(v.test_due)}"></div>
      <div class="field"><label>Bemerkung</label><input name="notes" value="${esc(v.notes)}"></div>
      <label class="check"><input type="checkbox" name="active" ${v.active ? "checked" : ""}> aktiv (in der Schnellauswahl anzeigen)</label>
      ${c ? `<p class="small muted">${c.fill_count} Füllungen${c.last_fill ? `, zuletzt ${fmtD(c.last_fill)}` : ""}</p>` : ""}
    </form>`, [
    { label: "Abbrechen" },
    { label: "Speichern", cls: "primary", onClick: async (d) => {
        const f = $("#cyl-form", d);
        if (!f.reportValidity()) return false;
        const body = Object.fromEntries(new FormData(f)); body.active = f.active.checked;
        try { await api(c ? "PUT" : "POST", c ? `/api/cylinders/${c.id}` : "/api/cylinders", body); toast("Flasche gespeichert ✓"); router(); }
        catch (e) { toast(e.message, true); return false; }
      } },
  ]);
}

async function saveSettings(body) {
  try { await api("PUT", "/api/settings", body); toast("Gespeichert ✓"); router(); }
  catch (e) { toast(e.message, true); }
}

// ------------------------------------------------------------------ Start
const VERSION = "__STAND__".startsWith("__") ? "Entwicklung" : "__STAND__"; // setzt GitHub beim Veröffentlichen
let neueVersion = false;
if ("serviceWorker" in navigator && location.protocol === "https:") {
  let hatte = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hatte) { neueVersion = true; zeigeCloud(); } hatte = true; });
  navigator.serviceWorker.register("./sw.js").then((r) => {
    document.addEventListener("visibilitychange", () => !document.hidden && navigator.onLine && r.update().catch(() => {}));
  }).catch((e) => console.warn("Offline-Betrieb nicht verfügbar:", e));
}
navigator.storage?.persist?.(); // Browser bitten, die lokalen Daten nicht wegzuräumen
setBeiAenderung(() => { zaehleOffen(); baldAbgleichen(); });
verbindeAnzeige(zeigeCloud, neueDatenAnzeigen);
await router();
starteAbgleich();
taeglicheSicherung().then(zeigeCloud).catch(console.error);
