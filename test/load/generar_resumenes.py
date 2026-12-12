"""Convierte los CSV oficiales de Locust en JSON por caso y por módulo."""

import csv
import json
import pathlib

BASE = pathlib.Path(__file__).resolve().parent.parent / "evidencias" / "carga"
CSV_DIR = BASE / "csv"
POR_CASO = BASE / "json" / "por-caso"
POR_CASO.mkdir(parents=True, exist_ok=True)

CASOS = [
    "PC-IMP-01", "PC-IMP-02", "PC-IMP-03", "PC-IMP-04", "PC-IMP-05", "PC-IMP-06",
    "PC-INV-01", "PC-INV-02", "PC-INV-03", "PC-INV-04", "PC-INV-05", "PC-INV-06",
]

customs, inventory = [], []
for code in CASOS:
    with (CSV_DIR / f"{code}_stats.csv").open(encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    agg = [r for r in rows if r["Name"] == "Aggregated"][0]
    endpoints = [r for r in rows if r["Name"] != "Aggregated"]
    obj = {
        "codigo": code,
        "parametros": {"usuarios": 10, "spawn_rate": 5, "duracion": "20s", "wait_time": "constant(0.5)"},
        "resumen": {
            "requests": int(agg["Request Count"]),
            "failures": int(agg["Failure Count"]),
            "rps": round(float(agg["Requests/s"]), 2),
            "avg_ms": round(float(agg["Average Response Time"]), 1),
            "min_ms": round(float(agg["Min Response Time"]), 1),
            "max_ms": round(float(agg["Max Response Time"]), 1),
            "p50_ms": int(float(agg["50%"])),
            "p95_ms": int(float(agg["95%"])),
            "p99_ms": int(float(agg["99%"])),
        },
        "endpoints": [
            {
                "nombre": e["Name"],
                "reqs": int(e["Request Count"]),
                "fails": int(e["Failure Count"]),
                "avg_ms": round(float(e["Average Response Time"]), 1),
                "p95_ms": int(float(e["95%"])),
                "rps": round(float(e["Requests/s"]), 2),
            }
            for e in endpoints
        ],
    }
    (POR_CASO / f"{code}.json").write_text(json.dumps(obj, indent=2, ensure_ascii=False), encoding="utf-8")
    (customs if "IMP" in code else inventory).append(obj)
    r = obj["resumen"]
    print(f"{code}: reqs={r['requests']} fails={r['failures']} rps={r['rps']} avg={r['avg_ms']}ms p50={r['p50_ms']}ms p95={r['p95_ms']}ms p99={r['p99_ms']}ms")

(BASE / "json" / "customs-carga.json").write_text(
    json.dumps({"modulo": "Importaciones", "escenarios": customs}, indent=2, ensure_ascii=False),
    encoding="utf-8",
)
(BASE / "json" / "inventory-carga.json").write_text(
    json.dumps({"modulo": "Inventario y Kardex", "escenarios": inventory}, indent=2, ensure_ascii=False),
    encoding="utf-8",
)
