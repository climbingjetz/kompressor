"""Wandelt die Datenbank des bisherigen Logbuchs (kompressor.sqlite) in eine Sicherung für die Web-App um.
Aufruf:  py -3 export_alt.py <kompressor.sqlite> <ziel.json>      Die alte Datenbank wird nur gelesen."""
import json
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

quelle, ziel = Path(sys.argv[1]).resolve(), Path(sys.argv[2])
con = sqlite3.connect(f"{quelle.as_uri()}?mode=ro", uri=True)
con.row_factory = sqlite3.Row
lies = lambda sql: [dict(r) for r in con.execute(sql)]


def utc(lokal):
    return datetime.fromisoformat(lokal).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def fertig(r, kennung):
    return {**r, "id": kennung, "geaendert": utc(r["updated_at"]), "geloescht": None}


flaschen_je = {}
for c in lies("SELECT * FROM fill_cylinders ORDER BY id"):
    flaschen_je.setdefault(c["fill_id"], []).append({k: c[k] for k in ("owner", "cylinder_no", "volume_l", "pressure_bar", "gas", "test_ok")})
fuell = [{**fertig(r, f"alt-f-{r['id']}"), "cylinders": flaschen_je.get(r["id"], [])} for r in lies("SELECT * FROM fills ORDER BY id")]
wart, belegt = [], set()
for r in lies("SELECT * FROM maintenance ORDER BY voided, id"):
    kennung = f"alt-f-{r['fill_id']}~{r['kind']}" if r["fill_id"] else f"alt-w-{r['id']}"
    if kennung in belegt:
        kennung = f"alt-w-{r['id']}"
    belegt.add(kennung)
    wart.append({**fertig(r, kennung), "fill_id": f"alt-f-{r['fill_id']}" if r["fill_id"] else None})
flaschen = [fertig(r, f"alt-c-{r['id']}") for r in lies("SELECT * FROM cylinders ORDER BY id")]
jetzt = datetime.now()
einst = [{"id": r["key"], "wert": json.loads(r["value"]), "geaendert": utc(jetzt.isoformat())}
         for r in lies("SELECT * FROM settings") if r["key"] != "schema_version"]
art = {"fill": "f", "maintenance": "w", "cylinder": "c"}
prot = [{"id": f"alt-p-{r['id']}", "ts": r["ts"], "action": r["action"], "entity": r["entity"], "data": (r["data"] or "")[:8000] or None,
         "entity_id": f"alt-{art[r['entity']]}-{r['entity_id']}" if r["entity"] in art and r["entity_id"] else None,
         "geraet": "altes Logbuch", "geaendert": utc(r["ts"])} for r in lies("SELECT * FROM audit ORDER BY id")]
ziel.write_text(json.dumps({"format": "kompressor-logbuch", "version": 1, "erstellt": jetzt.strftime("%Y-%m-%dT%H:%M:%S"), "grund": "aus altem Logbuch",
                            "daten": {"fuellungen": fuell, "wartungen": wart, "flaschen": flaschen, "einstellungen": einst, "protokoll": prot}},
                           ensure_ascii=False, indent=1), encoding="utf-8")
print(f"{len(fuell)} Füllungen, {len(wart)} Wartungen, {len(flaschen)} Flaschen, {len(prot)} Protokolleinträge -> {ziel}")
