"""Pruebas de carga deterministas con Locust — Compras y Ventas.

Cubre seis escenarios de solo lectura (PC-CV-01 a PC-CV-06) sobre los
endpoints de Compras y Ventas. No usa `random`: la espera es la constante de
`comun.UsuarioDeterministico` y los parámetros son fijos o dependen del índice
del usuario de forma determinista.

Uso (desde Sistema-gestion-mype-sunat):
  locust.exe -f test/load/locust_compras_ventas.py Usuario_PC_CV_01 --headless \
    -H http://localhost:3000 -u 10 -r 5 -t 20s --html=... --csv=... --logfile=...
"""
import os

from locust import SequentialTaskSet, task

from comun import UsuarioDeterministico

PROVEEDOR_DOC = os.getenv('LOCUST_CV_PROVEEDOR', '20100070970')
FECHA_CAJA = os.getenv('LOCUST_CV_FECHA_CAJA', '2026-12-16')
ANIO_REPORTE = os.getenv('LOCUST_CV_ANIO', '2026')
MES_REPORTE = os.getenv('LOCUST_CV_MES', '12')


class Flujo_PC_CV_01(SequentialTaskSet):
    """PC-CV-01 · Registro de compras: listado general y por página."""

    @task
    def paso_1_listado_compras(self) -> None:
        self.user.get_deterministico('/api/v1/purchases', '[PC-CV-01] GET purchases')

    @task
    def paso_2_primera_pagina(self) -> None:
        self.user.get_deterministico(
            '/api/v1/purchases',
            '[PC-CV-01] GET purchases?limit&offset',
            params={'limit': 20, 'offset': 0},
        )


class Flujo_PC_CV_02(SequentialTaskSet):
    """PC-CV-02 · Cuentas por pagar consolidadas por proveedor."""

    @task
    def paso_1_payables(self) -> None:
        self.user.get_deterministico(
            '/api/v1/purchases/payables',
            '[PC-CV-02] GET purchases/payables',
        )


class Flujo_PC_CV_03(SequentialTaskSet):
    """PC-CV-03 · Estado de cuenta del proveedor (paginación)."""

    @task
    def paso_1_estado_cuenta(self) -> None:
        self.user.get_deterministico(
            f'/api/v1/purchases/suppliers/{PROVEEDOR_DOC}/statement',
            '[PC-CV-03] GET supplier statement',
            params={'limit': 100, 'offset': 0},
        )

    @task
    def paso_2_estado_cuenta_pagina2(self) -> None:
        self.user.get_deterministico(
            f'/api/v1/purchases/suppliers/{PROVEEDOR_DOC}/statement',
            '[PC-CV-03] GET supplier statement offset 100',
            params={'limit': 100, 'offset': 100},
        )


class Flujo_PC_CV_04(SequentialTaskSet):
    """PC-CV-04 · Cotizaciones y pedidos de venta."""

    @task
    def paso_1_cotizaciones(self) -> None:
        self.user.get_deterministico(
            '/api/v1/sales/quotes',
            '[PC-CV-04] GET sales/quotes?kind=COTIZACION',
            params={'kind': 'COTIZACION'},
        )

    @task
    def paso_2_pedidos(self) -> None:
        self.user.get_deterministico(
            '/api/v1/sales/quotes',
            '[PC-CV-04] GET sales/quotes?kind=PEDIDO',
            params={'kind': 'PEDIDO'},
        )


class Flujo_PC_CV_05(SequentialTaskSet):
    """PC-CV-05 · Cierre de caja: cierres y resumen diario."""

    @task
    def paso_1_cierres(self) -> None:
        self.user.get_deterministico(
            '/api/v1/sales/cash-closures',
            '[PC-CV-05] GET sales/cash-closures',
        )

    @task
    def paso_2_resumen(self) -> None:
        self.user.get_deterministico(
            '/api/v1/sales/cash-closures/summary',
            '[PC-CV-05] GET cash-closures/summary',
            params={'date': FECHA_CAJA},
        )


class Flujo_PC_CV_06(SequentialTaskSet):
    """PC-CV-06 · Reporte de ventas y margen + cuentas por cobrar."""

    @task
    def paso_1_reporte_ventas(self) -> None:
        self.user.get_deterministico(
            '/api/v1/invoices/reports/sales',
            '[PC-CV-06] GET invoices/reports/sales',
            params={'year': ANIO_REPORTE, 'month': MES_REPORTE},
        )

    @task
    def paso_2_cobrar(self) -> None:
        self.user.get_deterministico(
            '/api/v1/collections',
            '[PC-CV-06] GET collections',
            params={'limit': 100},
        )


class Usuario_PC_CV_01(UsuarioDeterministico):
    tasks = [Flujo_PC_CV_01]


class Usuario_PC_CV_02(UsuarioDeterministico):
    tasks = [Flujo_PC_CV_02]


class Usuario_PC_CV_03(UsuarioDeterministico):
    tasks = [Flujo_PC_CV_03]


class Usuario_PC_CV_04(UsuarioDeterministico):
    tasks = [Flujo_PC_CV_04]


class Usuario_PC_CV_05(UsuarioDeterministico):
    tasks = [Flujo_PC_CV_05]


class Usuario_PC_CV_06(UsuarioDeterministico):
    tasks = [Flujo_PC_CV_06]
