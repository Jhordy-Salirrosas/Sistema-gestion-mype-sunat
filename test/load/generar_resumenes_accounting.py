"""Convierte los CSV de Locust de Contabilidad en JSON por caso y por módulo.

Lee `test/evidencias/carga/csv/PC-CON-XX_stats.csv` y escribe:
- `json/por-caso/PC-CON-XX.json` con el agregado y el detalle por endpoint.
- `json/accounting-carga.json` con el resumen de los seis escenarios.

No toca los archivos de Importaciones ni de Inventario.
"""

import csv
import json
import pathlib

BASE = pathlib.Path(__file__).resolve().parent.parent / "evidencias" / "carga"
CSV_DIR = BASE / "csv"
JSON_DIR = BASE / "json"
POR_CASO = JSON_DIR / "por-caso"
POR_CASO.mkdir(parents=True, exist_ok=True)

CASOS = ["PC-CON-01", "PC-CON-02", "PC-CON-03", "PC-CON-04", "PC-CON-05", "PC-CON-06"]

PARAMETROS = {
    "usuarios": 10,
    "spawn_rate": 5,
    "duracion": "20s",
    "wait_time": "constant(0.5)",
}


def numero(valor: str) -> float:
    """Convierte el texto del CSV en número, tolerando celdas vacías."""
    try:
        return float(str(valor).strip())
    except (TypeError, ValueError):
        return 0.0


def leer_caso(codigo: str) -> dict | None:
    ruta = CSV_DIR / f"{codigo}_stats.csv"
    if not ruta.exists():
        print(f"{codigo}: sin CSV ({ruta.name}); se omite")
        return None

    with ruta.open(encoding="utf-8") as manejador:
        filas = list(csv.DictReader(manejador))
    if not filas:
        print(f"{codigo}: CSV vacío")
        return None

    agregados = [f for f in filas if (f.get("Name") or "").strip() == "Aggregated"]
    if not agregados:
        print(f"{codigo}: el CSV no trae la fila Aggregated")
        return None
    total = agregados[0]
    endpoints = [f for f in filas if (f.get("Name") or "").strip() != "Aggregated"]

    return {
        "codigo": codigo,
        "parametros": PARAMETROS,
        "resumen": {
            "requests": int(numero(total.get("Request Count"))),
            "failures": int(numero(total.get("Failure Count"))),
            "rps": round(numero(total.get("Requests/s")), 2),
            "avg_ms": round(numero(total.get("Average Response Time")), 1),
            "min_ms": round(numero(total.get("Min Response Time")), 1),
            "max_ms": round(numero(total.get("Max Response Time")), 1),
            "p50_ms": int(numero(total.get("50%"))),
            "p95_ms": int(numero(total.get("95%"))),
            "p99_ms": int(numero(total.get("99%"))),
        },
        "endpoints": [
            {
                "nombre": fila.get("Name", ""),
                "metodo": fila.get("Type", ""),
                "reqs": int(numero(fila.get("Request Count"))),
                "fails": int(numero(fila.get("Failure Count"))),
                "avg_ms": round(numero(fila.get("Average Response Time")), 1),
                "p95_ms": int(numero(fila.get("95%"))),
                "max_ms": round(numero(fila.get("Max Response Time")), 1),
                "rps": round(numero(fila.get("Requests/s")), 2),
            }
            for fila in endpoints
        ],
    }


def main() -> None:
    escenarios = []
    for codigo in CASOS:
        caso = leer_caso(codigo)
        if not caso:
            continue
        (POR_CASO / f"{codigo}.json").write_text(
            json.dumps(caso, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        escenarios.append(caso)
        resumen = caso["resumen"]
        print(
            f"{codigo}: reqs={resumen['requests']} fails={resumen['failures']} "
            f"rps={resumen['rps']} avg={resumen['avg_ms']}ms "
            f"p50={resumen['p50_ms']}ms p95={resumen['p95_ms']}ms p99={resumen['p99_ms']}ms"
        )

    salida = JSON_DIR / "accounting-carga.json"
    salida.write_text(
        json.dumps(
            {"modulo": "Contabilidad", "escenarios": escenarios},
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    print(f"\n{len(escenarios)} escenarios escritos en {salida.relative_to(BASE.parent.parent)}")


if __name__ == "__main__":
    main()
