#!/usr/bin/env node
/**
 * Verificación de aceptación contra el sistema desplegado.
 *
 * POR QUÉ EXISTE
 *
 * Los casos del plan de pruebas se ejecutaban a mano en el navegador, así que
 * el resultado no era repetible: dependía de qué se recordaba probar. Este
 * script convierte los casos que se pueden comprobar por API en aserciones
 * deterministas. Cualquiera del equipo obtiene el mismo veredicto con el mismo
 * comando, y sirve además como comprobación de humo tras un despliegue.
 *
 * QUÉ CUBRE
 *
 *   10.1  Salud del servicio y de la base
 *   2.1   Ruta protegida sin token → 401
 *   1.1   Login con credenciales válidas
 *   1.2   Credenciales incorrectas → mensaje genérico
 *   1.3   Correo con formato inválido → 400
 *   D-02  Contraseña corta no se rechaza por longitud, se rechaza por credenciales
 *   2.3   El Auditor consulta facturación
 *   2.2   Rol sin permiso no gestiona permisos → 403
 *   3.4   La bandeja devuelve comprobantes con sus datos fiscales
 *
 * LO QUE NO CUBRE
 *
 * Todo lo que exige mirar la pantalla: capturas, validaciones que solo pinta el
 * frontend y los casos de resiliencia (necesitan activar el caos).
 *
 * USO
 *
 *   node scripts/aceptacion-prod.mjs
 *   node scripts/aceptacion-prod.mjs --base http://127.0.0.1:3000
 *   node scripts/aceptacion-prod.mjs --json
 *
 * Variables: BASE_URL, DEMO_PASSWORD (por defecto Password123!#).
 */

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const valor = (name, porDefecto) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : porDefecto;
};

const BASE = (valor('--base', process.env.BASE_URL) || 'https://sistema-mype-sunat-back.onrender.com')
  .replace(/\/+$/, '');
const CLAVE_DEMO = process.env.DEMO_PASSWORD || 'Password123!#';
const JSON_ONLY = flag('--json');

const ADMIN = 'admin@mype.pe';
const AUDITOR = 'auditor@mype.pe';
const FACTURADOR = 'facturador@mype.pe';

const sesiones = new Map();

async function pedir(ruta, { metodo = 'GET', token, cuerpo, timeout = 45000 } = {}) {
  const inicio = Date.now();
  const respuesta = await fetch(BASE + ruta, {
    method: metodo,
    headers: {
      ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
    signal: AbortSignal.timeout(timeout),
  });
  const texto = await respuesta.text();
  let json = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    json = null;
  }
  return { estado: respuesta.status, texto, json, ms: Date.now() - inicio };
}

async function sesion(email, clave = CLAVE_DEMO) {
  const llave = `${email}|${clave}`;
  if (!sesiones.has(llave)) {
    sesiones.set(
      llave,
      await pedir('/api/v1/auth/login', { metodo: 'POST', cuerpo: { email, password: clave } }),
    );
  }
  return sesiones.get(llave);
}

const pruebas = [
  {
    caso: '10.1',
    nombre: 'Salud del servicio y de la base',
    async correr() {
      const r = await pedir('/health', { timeout: 90000 });
      const ok = r.estado === 200 && r.json?.status === 'ok' && r.json?.database === 'connected';
      return { ok, detalle: `HTTP ${r.estado} · ${r.texto.slice(0, 80)}${r.ms > 5000 ? ` · ${r.ms} ms (arranque en frío)` : ''}` };
    },
  },
  {
    caso: '2.1',
    nombre: 'Ruta protegida y perfil sin token',
    async correr() {
      const a = await pedir('/api/v1/invoices?page=1&limit=1');
      const b = await pedir('/api/v1/auth/profile');
      return {
        ok: a.estado === 401 && b.estado === 401,
        detalle: `/invoices → ${a.estado} · /auth/profile → ${b.estado}`,
      };
    },
  },
  {
    caso: '1.1',
    nombre: 'Login con credenciales válidas',
    async correr() {
      const r = await sesion(ADMIN);
      const ok = r.estado === 200 && typeof r.json?.accessToken === 'string' &&
        r.json?.user?.role === 'ADMIN' && Array.isArray(r.json?.companies);
      return {
        ok,
        detalle: `HTTP ${r.estado} · rol ${r.json?.user?.role ?? '—'} · token ${r.json?.accessToken ? 'emitido' : 'ausente'}`,
      };
    },
  },
  {
    caso: '1.2',
    nombre: 'Credenciales incorrectas sin revelar la cuenta',
    async correr() {
      const r = await sesion(ADMIN, 'ClaveIncorrecta123');
      const texto = (r.json?.detail || r.texto || '').toLowerCase();
      const generico = texto.includes('credenciales');
      const revela = /no existe|no encontrad|no registrad/.test(texto);
      return { ok: r.estado === 401 && generico && !revela, detalle: `HTTP ${r.estado} · «${texto.slice(0, 90)}»` };
    },
  },
  {
    caso: '1.3',
    nombre: 'Correo con formato inválido',
    async correr() {
      const r = await pedir('/api/v1/auth/login', {
        metodo: 'POST',
        cuerpo: { email: 'usuario-sin-arroba', password: CLAVE_DEMO },
      });
      return { ok: r.estado === 400, detalle: `HTTP ${r.estado} · ${r.texto.slice(0, 90)}` };
    },
  },
  {
    caso: 'D-02',
    nombre: 'Contraseña corta se rechaza por credenciales, no por longitud',
    async correr() {
      const r = await pedir('/api/v1/auth/login', {
        metodo: 'POST',
        cuerpo: { email: ADMIN, password: '1234' },
      });
      // Antes de la corrección el DTO devolvía 400 por longitud.
      return { ok: r.estado === 401, detalle: `HTTP ${r.estado} (esperado 401, no 400)` };
    },
  },
  {
    caso: '2.3',
    nombre: 'El Auditor consulta facturación',
    async correr() {
      const r = await sesion(AUDITOR);
      if (r.estado !== 200) return { ok: false, detalle: `login HTTP ${r.estado}` };
      const bandeja = await pedir('/api/v1/invoices?page=1&limit=1', { token: r.json.accessToken });
      return {
        ok: r.json?.user?.role === 'AUDITOR' && bandeja.estado === 200,
        detalle: `rol ${r.json?.user?.role} · bandeja HTTP ${bandeja.estado}`,
      };
    },
  },
  {
    caso: '2.2',
    nombre: 'Rol sin permiso no gestiona permisos',
    async correr() {
      const r = await sesion(FACTURADOR);
      if (r.estado !== 200) return { ok: false, detalle: `login HTTP ${r.estado}` };
      const intento = await pedir('/api/v1/auth/module-permissions', {
        metodo: 'PUT',
        token: r.json.accessToken,
        cuerpo: { role: 'ADMIN', moduleCode: 'M1', canView: true, canWrite: true },
      });
      return {
        ok: intento.estado === 403,
        detalle: `rol ${r.json?.user?.role} · PUT → ${intento.estado} · ${(intento.json?.detail || '').slice(0, 60)}`,
      };
    },
  },
  {
    caso: '3.4',
    nombre: 'La bandeja devuelve comprobantes con datos fiscales',
    async correr() {
      const r = await sesion(ADMIN);
      const bandeja = await pedir('/api/v1/invoices?page=1&limit=1', { token: r.json?.accessToken });
      const item = bandeja.json?.data?.[0];
      const ok = bandeja.estado === 200 && Boolean(item?.serie) && Boolean(item?.tipo_comprobante);
      return {
        ok,
        detalle: ok
          ? `${item.tipo_comprobante}-${item.serie}-${item.correlativo ?? '?'} · registros ${bandeja.json?.total ?? bandeja.json?.meta?.total ?? bandeja.json?.data?.length}`
          : `HTTP ${bandeja.estado} · sin comprobantes`,
      };
    },
  },
];

const resultados = [];
for (const prueba of pruebas) {
  let resultado;
  try {
    resultado = await prueba.correr();
  } catch (error) {
    resultado = { ok: false, detalle: `error: ${error.message}` };
  }
  resultados.push({ caso: prueba.caso, nombre: prueba.nombre, ...resultado });
}

const aprobadas = resultados.filter((r) => r.ok).length;
const fallidas = resultados.length - aprobadas;

if (JSON_ONLY) {
  console.log(JSON.stringify({ base: BASE, aprobadas, fallidas, resultados }, null, 2));
} else {
  console.log(`\nVerificación de aceptación · ${BASE}\n`);
  const anchoCaso = 6;
  const anchoNombre = Math.max(...resultados.map((r) => r.nombre.length));
  for (const r of resultados) {
    const marca = r.ok ? 'PASA' : 'FALLA';
    console.log(
      `${r.caso.padEnd(anchoCaso)}  ${marca.padEnd(6)}  ${r.nombre.padEnd(anchoNombre)}  ${r.detalle}`,
    );
  }
  console.log(`\n${aprobadas} de ${resultados.length} comprobaciones pasan.`);
  if (fallidas > 0) console.log(`${fallidas} fallan: revisar el detalle de arriba.`);
}

process.exit(fallidas === 0 ? 0 : 1);
