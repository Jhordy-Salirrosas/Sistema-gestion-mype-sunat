"""Convierte los CSV de Locust de Compras y Ventas en JSON por caso y por módulo."""
import csv, json, pathlib

BASE = pathlib.Path(__file__).resolve().parent.parent / 'evidencias' / 'carga' / 'compras-ventas'
CSV = BASE / 'csv'; OUT = BASE / 'json'; (OUT / 'por-caso').mkdir(parents=True, exist_ok=True)
CASOS = [f'PC-CV-{n:02d}' for n in range(1, 7)]
PARAMS = {'usuarios': 10, 'spawn_rate': 5, 'duracion': '20s', 'wait_time': 'constant(0.5)'}

def num(v):
    try: return float(str(v).strip())
    except Exception: return 0.0

def leer(codigo):
    with (CSV / f'{codigo}_stats.csv').open(encoding='utf-8-sig', newline='') as fh:
        filas = list(csv.DictReader(fh))
    agg = next(f for f in filas if f.get('Name') == 'Aggregated')
    eps = [f for f in filas if f.get('Name') != 'Aggregated']
    return {
        'codigo': codigo,
        'parametros': PARAMS,
        'resumen': {
            'requests': int(num(agg['Request Count'])), 'failures': int(num(agg['Failure Count'])),
            'rps': round(num(agg['Requests/s']), 2), 'avg_ms': round(num(agg['Average Response Time']), 1),
            'min_ms': round(num(agg['Min Response Time']), 1), 'max_ms': round(num(agg['Max Response Time']), 1),
            'p50_ms': num(agg['50%']), 'p95_ms': num(agg['95%']), 'p99_ms': num(agg['99%']),
        },
        'endpoints': [{
            'nombre': e['Name'], 'metodo': e['Type'], 'reqs': int(num(e['Request Count'])),
            'fails': int(num(e['Failure Count'])), 'avg_ms': round(num(e['Average Response Time']), 1),
            'p50_ms': num(e['50%']), 'p95_ms': num(e['95%']), 'max_ms': round(num(e['Max Response Time']), 1),
            'rps': round(num(e['Requests/s']), 2),
        } for e in eps],
    }

casos = [leer(c) for c in CASOS]
for c in casos:
    (OUT / 'por-caso' / (c['codigo'] + '.json')).write_text(json.dumps(c, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
total = {'requests': sum(c['resumen']['requests'] for c in casos), 'failures': sum(c['resumen']['failures'] for c in casos)}
(OUT / 'compras-ventas-carga.json').write_text(json.dumps({'modulo': 'Compras y Ventas', 'herramienta': 'Locust 2.46.0', 'escenarios': casos, 'total': total}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(total)
for c in casos: print(c['codigo'], c['resumen'])
