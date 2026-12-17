"""Pruebas de carga determinísticas con Locust — Módulo de Importaciones (PC-IMP-01 a PC-IMP-06).

Cubre secuencialmente los 11 controladores reales de `src/modules/customs` sin selección aleatoria.
"""

from locust import SequentialTaskSet, task
from comun import UsuarioDeterministico

FILTROS_PROVEEDOR = ("", "CN", "Tech")


class Flujo_PC_IMP_01(SequentialTaskSet):
    """PC-IMP-01 · Panel General y Configuración Aduanera."""

    @task
    def paso_1_declaraciones(self) -> None:
        self.user.get_deterministico("/api/v1/customs/declarations", "[PC-IMP-01] GET declarations")

    @task
    def paso_2_monedas(self) -> None:
        self.user.get_deterministico("/api/v1/master-data/currencies", "[PC-IMP-01] GET currencies")

    @task
    def paso_3_paises(self) -> None:
        self.user.get_deterministico("/api/v1/master-data/countries", "[PC-IMP-01] GET countries")

    @task
    def paso_4_puertos(self) -> None:
        self.user.get_deterministico("/api/v1/master-data/ports", "[PC-IMP-01] GET ports")

    @task
    def paso_5_incoterms(self) -> None:
        self.user.get_deterministico("/api/v1/master-data/incoterms", "[PC-IMP-01] GET incoterms")

    @task
    def paso_6_aduanas(self) -> None:
        self.user.get_deterministico("/api/v1/master-data/customs-offices", "[PC-IMP-01] GET customs-offices")

    @task
    def paso_7_bancos(self) -> None:
        self.user.get_deterministico("/api/v1/master-data/authorized-banks", "[PC-IMP-01] GET authorized-banks")

    @task
    def paso_8_agentes(self) -> None:
        self.user.get_deterministico("/api/v1/master-data/customs-brokers", "[PC-IMP-01] GET customs-brokers")


class Flujo_PC_IMP_02(SequentialTaskSet):
    """PC-IMP-02 · Proveedores del Exterior y Cotizaciones RFQ."""

    @task
    def paso_1_proveedores(self) -> None:
        idx = (self.user.user_index + self.user.iteracion) % len(FILTROS_PROVEEDOR)
        q = FILTROS_PROVEEDOR[idx]
        params = {"q": q} if q else None
        self.user.get_deterministico("/api/v1/customs/suppliers", "[PC-IMP-02] GET suppliers", params=params)

    @task
    def paso_2_cotizaciones(self) -> None:
        self.user.get_deterministico("/api/v1/customs/quotations", "[PC-IMP-02] GET quotations")
        self.user.iteracion += 1


class Flujo_PC_IMP_03(SequentialTaskSet):
    """PC-IMP-03 · Pedidos al Exterior y Tránsito Aduanero."""

    @task
    def paso_1_ordenes(self) -> None:
        self.user.get_deterministico("/api/v1/customs/orders", "[PC-IMP-03] GET orders")

    @task
    def paso_2_embarques(self) -> None:
        self.user.get_deterministico("/api/v1/customs/shipments", "[PC-IMP-03] GET shipments")


class Flujo_PC_IMP_04(SequentialTaskSet):
    """PC-IMP-04 · Despacho DAM y Liquidaciones CDA."""

    @task
    def paso_1_declaraciones(self) -> None:
        self.user.get_deterministico("/api/v1/customs/declarations", "[PC-IMP-04] GET declarations")

    @task
    def paso_2_liquidaciones(self) -> None:
        self.user.get_deterministico("/api/v1/customs/settlements", "[PC-IMP-04] GET settlements")

    @task
    def paso_3_liquidaciones_pendientes(self) -> None:
        self.user.get_deterministico("/api/v1/customs/settlements/pending", "[PC-IMP-04] GET settlements/pending")


class Flujo_PC_IMP_05(SequentialTaskSet):
    """PC-IMP-05 · Recepción Física y Costeo NIC 2."""

    @task
    def paso_1_actas_recepcion(self) -> None:
        self.user.get_deterministico("/api/v1/customs/goods-receipt", "[PC-IMP-05] GET goods-receipt")

    @task
    def paso_2_embarques_elegibles(self) -> None:
        self.user.get_deterministico("/api/v1/customs/landed-cost/eligible-shipments", "[PC-IMP-05] GET eligible-shipments")

    @task
    def paso_3_facturas_elegibles(self) -> None:
        self.user.get_deterministico("/api/v1/customs/landed-cost/eligible-invoices", "[PC-IMP-05] GET eligible-invoices")


class Flujo_PC_IMP_06(SequentialTaskSet):
    """PC-IMP-06 · Contabilidad Aduanera y SIRE Compras."""

    @task
    def paso_1_reglas_contables(self) -> None:
        self.user.get_deterministico("/api/v1/customs/accounting/rules", "[PC-IMP-06] GET accounting/rules")

    @task
    def paso_2_sire_registros(self) -> None:
        self.user.get_deterministico("/api/v1/customs/sire-purchases/records", "[PC-IMP-06] GET sire-purchases/records")

    @task
    def paso_3_sire_conciliacion(self) -> None:
        self.user.get_deterministico("/api/v1/customs/sire-purchases/reconciliation", "[PC-IMP-06] GET sire-purchases/reconciliation")


class Usuario_PC_IMP_01(UsuarioDeterministico):
    tasks = [Flujo_PC_IMP_01]


class Usuario_PC_IMP_02(UsuarioDeterministico):
    tasks = [Flujo_PC_IMP_02]


class Usuario_PC_IMP_03(UsuarioDeterministico):
    tasks = [Flujo_PC_IMP_03]


class Usuario_PC_IMP_04(UsuarioDeterministico):
    tasks = [Flujo_PC_IMP_04]


class Usuario_PC_IMP_05(UsuarioDeterministico):
    tasks = [Flujo_PC_IMP_05]


class Usuario_PC_IMP_06(UsuarioDeterministico):
    tasks = [Flujo_PC_IMP_06]
