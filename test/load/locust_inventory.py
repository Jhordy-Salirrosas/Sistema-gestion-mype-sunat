"""Pruebas de carga determinísticas con Locust — Módulo de Inventario y Kardex (PC-INV-01 a PC-INV-06).

Cubre secuencialmente los 8 controladores reales de `src/modules/inventory` sin selección aleatoria.
"""

from locust import SequentialTaskSet, task
from comun import UsuarioDeterministico

RANGOS_KARDEX = (
    ("2026-01-01", "2026-12-31"),
    ("2026-06-01", "2026-12-31"),
)


class Flujo_PC_INV_01(SequentialTaskSet):
    """PC-INV-01 · Existencias, Catálogo y Mantenedores SUNAT."""

    @task
    def paso_1_almacenes(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/stocks/warehouses", "[PC-INV-01] GET warehouses")

    @task
    def paso_2_existencias(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/stocks", "[PC-INV-01] GET stocks")

    @task
    def paso_3_productos(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/stocks/products", "[PC-INV-01] GET products")

    @task
    def paso_4_unidades(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/catalogs/units", "[PC-INV-01] GET catalogs/units")

    @task
    def paso_5_tipos_existencia(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/catalogs/existence-types", "[PC-INV-01] GET existence-types")

    @task
    def paso_6_marcas(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/catalogs/brands", "[PC-INV-01] GET catalogs/brands")

    @task
    def paso_7_categorias(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/catalogs/categories", "[PC-INV-01] GET catalogs/categories")


class Flujo_PC_INV_02(SequentialTaskSet):
    """PC-INV-02 · Saldo Inicial (Op. 16) y Movimientos Internos."""

    @task
    def paso_1_saldo_inicial(self) -> None:
        self.user.get_deterministico(
            "/api/v1/inventory/movements",
            "[PC-INV-02] GET movements (Op. 16)",
            params={"operationType": "16"},
        )

    @task
    def paso_2_movimientos(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/movements", "[PC-INV-02] GET movements")


class Flujo_PC_INV_03(SequentialTaskSet):
    """PC-INV-03 · Transferencias y Ajustes / Toma Física."""

    @task
    def paso_1_transferencias(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/transfers", "[PC-INV-03] GET transfers")

    @task
    def paso_2_ajustes(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/adjustments", "[PC-INV-03] GET adjustments")


class Flujo_PC_INV_04(SequentialTaskSet):
    """PC-INV-04 · Kardex Valorizado General y Consolidado."""

    @task
    def paso_1_kardex_general(self) -> None:
        idx = (self.user.user_index + self.user.iteracion) % len(RANGOS_KARDEX)
        start_d, end_d = RANGOS_KARDEX[idx]
        self.user.get_deterministico(
            "/api/v1/inventory/kardex",
            "[PC-INV-04] GET kardex",
            params={"startDate": start_d, "endDate": end_d},
        )

    @task
    def paso_2_kardex_consolidado(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/kardex/consolidated", "[PC-INV-04] GET kardex/consolidated")
        self.user.iteracion += 1


class Flujo_PC_INV_05(SequentialTaskSet):
    """PC-INV-05 · Libros Oficiales PLE 12.1 / 13.1."""

    @task
    def paso_1_obligacion_ple(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/ple/obligation/2026", "[PC-INV-05] GET ple/obligation/2026")


class Flujo_PC_INV_06(SequentialTaskSet):
    """PC-INV-06 · Configuración de Costeo e Integración Compras."""

    @task
    def paso_1_config_costeo(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/kardex/config", "[PC-INV-06] GET kardex/config")

    @task
    def paso_2_compras(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/purchases", "[PC-INV-06] GET purchases")

    @task
    def paso_3_cuentas_por_pagar(self) -> None:
        self.user.get_deterministico("/api/v1/inventory/purchases/payables", "[PC-INV-06] GET purchases/payables")


class Usuario_PC_INV_01(UsuarioDeterministico):
    tasks = [Flujo_PC_INV_01]


class Usuario_PC_INV_02(UsuarioDeterministico):
    tasks = [Flujo_PC_INV_02]


class Usuario_PC_INV_03(UsuarioDeterministico):
    tasks = [Flujo_PC_INV_03]


class Usuario_PC_INV_04(UsuarioDeterministico):
    tasks = [Flujo_PC_INV_04]


class Usuario_PC_INV_05(UsuarioDeterministico):
    tasks = [Flujo_PC_INV_05]


class Usuario_PC_INV_06(UsuarioDeterministico):
    tasks = [Flujo_PC_INV_06]
