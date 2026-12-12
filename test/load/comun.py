"""Utilidades determinísticas compartidas para pruebas de carga con Locust.

Garantiza determinismo estricto:
- Cero uso de `random` en tiempos, rutas ni datos de entrada.
- Espera fija (`constant(1)`) entre pasos.
- Autenticación JWT única cacheada para evitar saturar `/api/v1/auth/login` con 429.
"""

from locust import HttpUser, constant
import os
import threading
import requests

DEFAULT_HOST = os.getenv("LOCUST_HOST", "http://localhost:3000")
LOGIN_EMAIL = os.getenv("LOCUST_EMAIL", "admin@mype.pe")
LOGIN_PASSWORD = os.getenv("LOCUST_PASSWORD", "Password123!#")

_AUTH_LOCK = threading.Lock()
_CACHED_TOKEN: str | None = os.getenv("LOCUST_TOKEN") or None
_CACHED_COMPANY_ID: str | None = os.getenv("LOCUST_COMPANY_ID") or None
_USER_SEQ_LOCK = threading.Lock()
_USER_SEQ = 0


def siguiente_indice_usuario() -> int:
    global _USER_SEQ
    with _USER_SEQ_LOCK:
        _USER_SEQ += 1
        return _USER_SEQ


def obtener_credenciales_jwt(host: str) -> tuple[str, str | None]:
    """Obtiene y cachea el JWT de acceso una sola vez de forma determinística."""
    global _CACHED_TOKEN, _CACHED_COMPANY_ID
    if _CACHED_TOKEN:
        return _CACHED_TOKEN, _CACHED_COMPANY_ID

    with _AUTH_LOCK:
        if _CACHED_TOKEN:
            return _CACHED_TOKEN, _CACHED_COMPANY_ID

        url = f"{host.rstrip('/')}/api/v1/auth/login"
        resp = requests.post(
            url,
            json={"email": LOGIN_EMAIL, "password": LOGIN_PASSWORD},
            timeout=15,
        )
        resp.raise_for_status()
        data = resp.json()
        token = (
            data.get("access_token")
            or data.get("accessToken")
            or data.get("token")
            or (data.get("data") or {}).get("access_token")
        )
        if not token:
            raise RuntimeError(f"Respuesta de login sin access_token: {data}")

        user_obj = data.get("user") or (data.get("data") or {}).get("user") or {}
        company_id = (
            user_obj.get("companyId")
            or user_obj.get("company_id")
            or data.get("companyId")
        )
        _CACHED_TOKEN = token
        _CACHED_COMPANY_ID = company_id
        return _CACHED_TOKEN, _CACHED_COMPANY_ID


class UsuarioDeterministico(HttpUser):
    """Usuario base determinístico con espera fija de 0.5s y headers JWT."""

    abstract = True
    host = DEFAULT_HOST
    wait_time = constant(0.5)

    def on_start(self) -> None:
        self.user_index = siguiente_indice_usuario()
        self.iteracion = 0
        token, company_id = obtener_credenciales_jwt(self.host)
        self.auth_headers = {"Authorization": f"Bearer {token}"}
        if company_id:
            self.auth_headers["x-company-id"] = str(company_id)

    def get_deterministico(self, path: str, name: str, params: dict | None = None) -> None:
        with self.client.get(
            path,
            params=params,
            headers=self.auth_headers,
            name=name,
            catch_response=True,
        ) as resp:
            if 200 <= resp.status_code < 300:
                resp.success()
            else:
                resp.failure(f"HTTP {resp.status_code} en {path}")
