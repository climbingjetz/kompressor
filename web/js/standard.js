// Vorgaben laut Betriebsanleitung Junior II. In der App unter Setup änderbar.
export const STANDARD = {
  "manufacturer": "BAUER Kompressoren",
  "model": "Junior II",
  "compressor_name": "BAUER Junior II",
  "service_contact": "",
  "parts": [
    {
      "category": "Filterpatrone",
      "name": "TRIPLEX-Patrone (Elektromotor)",
      "part_no": "057679",
      "pack": "1 Stück",
      "supplier": "BAUER",
      "price": null,
      "notes": "Neugewicht steht auf der Patrone, gesättigt bei +14 g"
    },
    {
      "category": "Filterpatrone",
      "name": "Patrone mit CO-Entfernung (Benzinmotor)",
      "part_no": "059183",
      "pack": "1 Stück",
      "supplier": "BAUER",
      "price": null,
      "notes": "nur für Benzin-Anlagen (Junior II-B)"
    },
    {
      "category": "Öl",
      "name": "BAUER Kompressoröl",
      "part_no": "",
      "pack": "",
      "supplier": "BAUER",
      "price": null,
      "notes": "Ölwechselmenge ca. 360 ml · Nr. laut BAUER-Ölliste eintragen"
    },
    {
      "category": "Ansaugfilter",
      "name": "Mikronik-Filtereinsatz",
      "part_no": "",
      "pack": "",
      "supplier": "BAUER",
      "price": null,
      "notes": "Nr. laut Ersatzteilliste eintragen"
    },
    {
      "category": "Schmierstoff",
      "name": "WEICON WP 300 white (O-Ringe Patrone)",
      "part_no": "N19752",
      "pack": "",
      "supplier": "BAUER",
      "price": null,
      "notes": ""
    }
  ],
  "serial_no": "",
  "build_year": "",
  "commission_date": "",
  "base_hours": 0,
  "oil_type": "",
  "default_operator": "",
  "default_pressure_bar": 200,
  "condensate_reminder_min": 15,
  "kinds": [
    {
      "key": "oelwechsel",
      "name": "Ölwechsel",
      "interval_h": 1000,
      "interval_d": 365,
      "hint": "Mineralöl: 1000 h / 1 Jahr · Synthetiköl: 2000 h / 2 Jahre · ca. 360 ml",
      "fields": "amount"
    },
    {
      "key": "oel_nachfuellen",
      "name": "Öl nachgefüllt",
      "interval_h": null,
      "interval_d": null,
      "hint": "Nur gleiche Ölsorte nachfüllen",
      "fields": "amount"
    },
    {
      "key": "oelstand_geprueft",
      "name": "Ölstand geprüft",
      "interval_h": null,
      "interval_d": null,
      "hint": "Ölstand zwischen Min. und Max. am Peilstab"
    },
    {
      "key": "filterpatrone",
      "name": "Filterpatrone gewechselt",
      "interval_h": 12,
      "interval_d": null,
      "hint": "Triplex 057679: ca. 12–15 h bei 20 °C · gesättigt bei Neugewicht + 14 g",
      "fields": "weight"
    },
    {
      "key": "filter_gewogen",
      "name": "Filterpatrone gewogen",
      "interval_h": null,
      "interval_d": null,
      "hint": "Patrone ist gesättigt bei Neugewicht + 14 g (057679)",
      "fields": "weight1"
    },
    {
      "key": "ansaugfilter",
      "name": "Ansaugfilter gereinigt/gewechselt",
      "interval_h": 500,
      "interval_d": 365,
      "hint": "Siehe Wartungsheft"
    },
    {
      "key": "keilriemen",
      "name": "Keilriemen geprüft",
      "interval_h": 500,
      "interval_d": 365,
      "hint": "Alle 500 h, mind. jährlich · neuer Riemen nach 25 h nachspannen"
    },
    {
      "key": "sinterfilter",
      "name": "Sinterfilter Füllventil",
      "interval_h": null,
      "interval_d": null,
      "hint": "Reinigen, bei starker Verschmutzung erneuern"
    },
    {
      "key": "luftpruefung",
      "name": "Atemluftprüfung (EN 12021)",
      "interval_h": null,
      "interval_d": null,
      "hint": "Intervall nach deinen Vorgaben eintragen"
    },
    {
      "key": "ventile",
      "name": "Ventile geprüft/gewechselt",
      "interval_h": null,
      "interval_d": null,
      "hint": ""
    },
    {
      "key": "service",
      "name": "Service / Wartung (Werkstatt)",
      "interval_h": 500,
      "interval_d": 365,
      "hint": "Service A: 500 h oder jährlich"
    },
    {
      "key": "reparatur",
      "name": "Reparatur",
      "interval_h": null,
      "interval_d": null,
      "hint": ""
    },
    {
      "key": "sonstiges",
      "name": "Sonstiges",
      "interval_h": null,
      "interval_d": null,
      "hint": ""
    }
  ]
}
