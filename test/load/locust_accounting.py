"""Pruebas de carga determinísticas con Locust — Módulo de Contabilidad.

Cubre los catorce endpoints de consulta de `src/modules/accounting` en seis
escenarios secuenciales (PC-CON-01 a PC-CON-06). No usa `random`: los períodos
y las cuentas se eligen por índice determinístico, y la espera entre pasos es la
constante que define `comun.UsuarioDeterministico`.

Solo se mide lectura, más la validación del PLE, que no persiste nada. Los
endpoints de escritura (asientos, cuentas, cierres) quedan fuera para no alterar
la contabilidad durante la prueba.
"""

from locust import SequentialTaskSet, task

from comun import UsuarioDeterministico

# Períodos con datos reales en la base: 219, 43 y 1 asiento respectivamente.
PERIODOS = ("2026-11", "2026-12", "2026-10")

# Cuentas con movimiento confirmadas en el período de mayor volumen.
CUENTAS = ("1011", "1212", "101")

# Datos fijos para la validación del PLE: libro de ventas 14.1 de noviembre.
PLE_VALIDACION = {
    "year": 2026,
    "month": 11,
    "bookCode": "140100",
    "companyRuc": "20614142503",
}


def periodo_para(usuario) -> str:
    """Elige el período según el usuario y su iteración, sin azar."""
    return PERIODOS[(usuario.user_index + usuario.iteracion) % len(PERIODOS)]


def cuenta_para(usuario) -> str:
    """Elige la cuenta del mayor de forma determinística."""
    return CUENTAS[(usuario.user_index + usuario.iteracion) % len(CUENTAS)]


def post_deterministico(usuario, path: str, name: str, cuerpo: dict) -> None:
    """Envía un POST con el mismo criterio de éxito que `get_deterministico`."""
    with usuario.client.post(
        path,
        json=cuerpo,
        headers=usuario.auth_headers,
        name=name,
        catch_response=True,
    ) as respuesta:
        if 200 <= respuesta.status_code < 300:
            respuesta.success()
        else:
            respuesta.failure(f"HTTP {respuesta.status_code} en {path}")


class Flujo_PC_CON_01(SequentialTaskSet):
    """PC-CON-01 · Catálogo de cuentas y configuración contable."""

    @task
    def paso_1_catalogo(self) -> None:
        self.user.get_deterministico(
            "/api/v1/accounting/accounts",
            "[PC-CON-01] GET accounts",
        )

    @task
    def paso_2_catalogo_inactivas(self) -> None:
        # Se alterna por índice para cubrir ambas variantes del parámetro.
        incluir = (self.user.user_index + self.user.iteracion) % 2 == 0
        params = {"includeInactive": "true"} if incluir else None
        self.user.get_deterministico(
            "/api/v1/accounting/accounts",
            "[PC-CON-01] GET accounts?includeInactive",
            params=params,
        )

    @task
    def paso_3_tesoreria(self) -> None:
        self.user.get_deterministico(
            "/api/v1/accounting/treasury-accounts",
            "[PC-CON-01] GET treasury-accounts",
        )

    @task
    def paso_4_reglas(self) -> None:
        self.user.get_deterministico(
            "/api/v1/accounting/rules",
            "[PC-CON-01] GET rules",
        )

    @task
    def paso_5_mapeos(self) -> None:
        self.user.get_deterministico(
            "/api/v1/accounting/mappings",
            "[PC-CON-01] GET mappings",
        )


class Flujo_PC_CON_02(SequentialTaskSet):
    """PC-CON-02 · Libro Diario por período."""

    @task
    def paso_1_diario_periodo_elegido(self) -> None:
        periodo = periodo_para(self.user)
        self.user.get_deterministico(
            "/api/v1/accounting/entries",
            "[PC-CON-02] GET entries?period",
            params={"period": periodo},
        )

    @task
    def paso_2_diario_mes_anterior(self) -> None:
        self.user.get_deterministico(
            "/api/v1/accounting/entries",
            "[PC-CON-02] GET entries?period=2026-11",
            params={"period": "2026-11"},
        )

    @task
    def paso_3_diario_periodo_bajo(self) -> None:
        # 2026-10 tiene un solo asiento: mide el caso con pocos datos.
        self.user.get_deterministico(
            "/api/v1/accounting/entries",
            "[PC-CON-02] GET entries?period=2026-10",
            params={"period": "2026-10"},
        )

    @task
    def paso_4_diario_sin_periodo(self) -> None:
        # Sin parámetro el backend usa el período actual.
        self.user.get_deterministico(
            "/api/v1/accounting/entries",
            "[PC-CON-02] GET entries (actual)",
        )


class Flujo_PC_CON_03(SequentialTaskSet):
    """PC-CON-03 · Libro Mayor por cuenta."""

    @task
    def paso_1_cuentas_con_movimiento(self) -> None:
        periodo = periodo_para(self.user)
        self.user.get_deterministico(
            "/api/v1/accounting/accounts/with-movements",
            "[PC-CON-03] GET accounts/with-movements",
            params={"period": periodo},
        )

    @task
    def paso_2_mayor_cuenta_elegida(self) -> None:
        periodo = periodo_para(self.user)
        cuenta = cuenta_para(self.user)
        self.user.get_deterministico(
            "/api/v1/accounting/ledger",
            "[PC-CON-03] GET ledger?accountCode",
            params={"period": periodo, "accountCode": cuenta},
        )

    @task
    def paso_3_mayor_cuenta_fija(self) -> None:
        self.user.get_deterministico(
            "/api/v1/accounting/ledger",
            "[PC-CON-03] GET ledger?accountCode=1212",
            params={"period": "2026-11", "accountCode": "1212"},
        )

    @task
    def paso_4_mayor_solo_directos(self) -> None:
        # `soloDirectos` evita el consolidado de subcuentas: otra ruta de cálculo.
        self.user.get_deterministico(
            "/api/v1/accounting/ledger",
            "[PC-CON-03] GET ledger?soloDirectos",
            params={"period": "2026-11", "accountCode": "101", "soloDirectos": "true"},
        )


class Flujo_PC_CON_04(SequentialTaskSet):
    """PC-CON-04 · Reportes del período: comprobación, resultados y balance."""

    @task
    def paso_1_balance_comprobacion(self) -> None:
        periodo = periodo_para(self.user)
        self.user.get_deterministico(
            "/api/v1/accounting/trial-balance",
            "[PC-CON-04] GET trial-balance",
            params={"period": periodo},
        )

    @task
    def paso_2_estado_resultados(self) -> None:
        periodo = periodo_para(self.user)
        self.user.get_deterministico(
            "/api/v1/accounting/income-statement",
            "[PC-CON-04] GET income-statement",
            params={"period": periodo},
        )

    @task
    def paso_3_balance_general(self) -> None:
        periodo = periodo_para(self.user)
        self.user.get_deterministico(
            "/api/v1/accounting/balance-sheet",
            "[PC-CON-04] GET balance-sheet",
            params={"period": periodo},
        )


class Flujo_PC_CON_05(SequentialTaskSet):
    """PC-CON-05 · Períodos y vista previa del cierre."""

    @task
    def paso_1_periodos(self) -> None:
        self.user.get_deterministico(
            "/api/v1/accounting/periods",
            "[PC-CON-05] GET periods",
        )

    @task
    def paso_2_vista_previa_cierre(self) -> None:
        self.user.get_deterministico(
            "/api/v1/accounting/closing-preview/2026",
            "[PC-CON-05] GET closing-preview/2026",
        )

    @task
    def paso_3_auditoria(self) -> None:
        periodo = periodo_para(self.user)
        self.user.get_deterministico(
            "/api/v1/accounting/audit",
            "[PC-CON-05] GET audit",
            params={"period": periodo},
        )


class Flujo_PC_CON_06(SequentialTaskSet):
    """PC-CON-06 · Conciliación de IGV y validación del PLE."""

    @task
    def paso_1_conciliacion_igv(self) -> None:
        periodo = periodo_para(self.user)
        self.user.get_deterministico(
            "/api/v1/accounting/reconciliation/igv",
            "[PC-CON-06] GET reconciliation/igv",
            params={"period": periodo},
        )

    @task
    def paso_2_mapeos(self) -> None:
        self.user.get_deterministico(
            "/api/v1/accounting/mappings",
            "[PC-CON-06] GET mappings",
        )

    @task
    def paso_3_validacion_ple(self) -> None:
        # Valida la trama sin persistir: es el único POST seguro del módulo.
        post_deterministico(
            self.user,
            "/api/v1/accounting/ple/tax-validate",
            "[PC-CON-06] POST ple/tax-validate",
            PLE_VALIDACION,
        )


class Usuario_PC_CON_01(UsuarioDeterministico):
    tasks = [Flujo_PC_CON_01]


class Usuario_PC_CON_02(UsuarioDeterministico):
    tasks = [Flujo_PC_CON_02]


class Usuario_PC_CON_03(UsuarioDeterministico):
    tasks = [Flujo_PC_CON_03]


class Usuario_PC_CON_04(UsuarioDeterministico):
    tasks = [Flujo_PC_CON_04]


class Usuario_PC_CON_05(UsuarioDeterministico):
    tasks = [Flujo_PC_CON_05]


class Usuario_PC_CON_06(UsuarioDeterministico):
    tasks = [Flujo_PC_CON_06]
