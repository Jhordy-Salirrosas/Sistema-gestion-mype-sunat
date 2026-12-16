import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type FunctionalContext,
} from '../support/functionalApp';

/**
 * CF-CON-01 — Gestionar el plan de cuentas y el catálogo contable (CU-CON-01).
 *
 * Base real: PostgreSQL de pruebas (TEST_DATABASE_URL), sin dobles de Prisma.
 *
 * El CI solo aplica migraciones y no ejecuta el seed del PCGE, así que la prueba
 * siembra su propio catálogo mínimo (con la jerarquía padre-hijo que usa el
 * selector) antes de verificar. Así no depende del estado previo de la base.
 */
describeWithDatabase('CF-CON-01 · Plan de cuentas y catálogo contable', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/accounting/accounts';
  const runSuffix = Date.now().toString().slice(-5);
  const codigoNuevo = `9${runSuffix}`;

  const http = () => request(ctx.app.getHttpServer() as App);

  const listar = (includeInactive = false) =>
    http()
      .get(`${base}${includeInactive ? '?includeInactive=true' : ''}`)
      .set('Authorization', `Bearer ${token}`);

  const cuentas = [
    ['10', 'EFECTIVO Y EQUIVALENTES DE EFECTIVO', 'Activo', 'Deudora'],
    ['101', 'CAJA Y BANCOS', 'Activo', 'Deudora'],
    ['1011', 'CAJA', 'Activo', 'Deudora'],
    ['104', 'CUENTAS CORRIENTES EN INSTITUCIONES FINANCIERAS', 'Activo', 'Deudora'],
    ['1041', 'CUENTAS CORRIENTES EN INSTITUCIONES FINANCIERAS', 'Activo', 'Deudora'],
    ['12', 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', 'Activo realizable', 'Deudora'],
    ['121', 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', 'Activo realizable', 'Deudora'],
    ['1212', 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', 'Activo realizable', 'Deudora'],
    ['12121', 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', 'Activo realizable', 'Deudora'],
    ['40', 'TRIBUTOS Y APORTES AL SISTEMA DE PENSIONES Y DE SALUD', 'Pasivo', 'Acreedora'],
    ['401', 'GOBIERNO CENTRAL', 'Pasivo', 'Acreedora'],
    ['4011', 'IMPUESTO GENERAL A LAS VENTAS', 'Pasivo', 'Acreedora'],
    ['40111', 'IGV - CUENTA PROPIA', 'Pasivo', 'Acreedora'],
    ['401111', 'IGV - CUENTA PROPIA', 'Pasivo', 'Acreedora'],
    ['50', 'CAPITAL', 'Patrimonio', 'Acreedora'],
    ['70', 'VENTAS', 'Ingresos', 'Acreedora'],
    ['701', 'VENTAS', 'Ingresos', 'Acreedora'],
    ['7011', 'VENTAS', 'Ingresos', 'Acreedora'],
    ['70111', 'VENTAS', 'Ingresos', 'Acreedora'],
    ['60', 'COMPRAS', 'Gastos', 'Deudora'],
    ['601', 'COMPRAS', 'Gastos', 'Deudora'],
    ['6011', 'COMPRAS', 'Gastos', 'Deudora'],
    ['60111', 'COMPRAS', 'Gastos', 'Deudora'],
    ['69', 'COSTO DE VENTAS', 'Gastos', 'Deudora'],
    ['691', 'COSTO DE VENTAS', 'Gastos', 'Deudora'],
    ['6911', 'COSTO DE VENTAS', 'Gastos', 'Deudora'],
    ['69111', 'COSTO DE VENTAS', 'Gastos', 'Deudora'],
    ['20', 'MERCADERIAS', 'Activo', 'Deudora'],
    ['201', 'MERCADERIAS', 'Activo', 'Deudora'],
    ['2011', 'MERCADERIAS', 'Activo', 'Deudora'],
    ['20111', 'MERCADERIAS', 'Activo', 'Deudora'],
    ['58', 'SALDOS INTERMEDIARIOS', 'Saldos intermediarios', 'Acreedora'],
  ]

  const sembrarCatalogo = async () => {
    for (const [code, name, element, nature] of cuentas) {
      await ctx.prisma.accountingAccount.upsert({
        where: { code },
        update: { is_active: true },
        create: {
          code,
          name,
          element,
          nature,
          parent_code: code.length > 1 ? code.slice(0, -1) : null,
          level: code.length,
          is_active: true,
        },
      });
    }
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    await sembrarCatalogo();
    const company = await createTestCompany(ctx.prisma, 'cf-con-01');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    // La cuenta creada es global; no la borra cleanupCompany.
    await ctx.prisma.accountingAccount.deleteMany({ where: { code: codigoNuevo } });
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-CON-01-01 · lista el catálogo PCGE con las cuentas clave y su jerarquía', async () => {
    const response = await listar().expect(200);

    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThanOrEqual(cuentas.length);

    const codigos = new Set(response.body.map((cuenta: { code: string }) => cuenta.code));
    for (const esperado of ['10', '1011', '12', '12121', '1041']) {
      expect(codigos.has(esperado)).toBe(true);
    }

    // Cada cuenta trae la jerarquía que usa el selector.
    const primera = response.body[0];
    expect(primera).toHaveProperty('code');
    expect(primera).toHaveProperty('name');
    expect(primera).toHaveProperty('element');
    expect(primera).toHaveProperty('nature');
  });

  it('CF-CON-01-02 · el filtro por nombre y por código encuentra las cuentas esperadas', async () => {
    const response = await listar().expect(200);
    const lista = response.body as Array<{ code: string; name: string }>;

    // Filtro por nombre: la cuenta de caja.
    const caja = lista.filter((cuenta) => cuenta.name.toLowerCase().includes('caja'));
    expect(caja.length).toBeGreaterThan(0);

    // Filtro por código: la división de caja y bancos.
    const porCodigo = lista.filter((cuenta) => cuenta.code.includes('12121'));
    expect(porCodigo.length).toBeGreaterThan(0);
    expect(porCodigo.some((cuenta) => cuenta.code === '12121')).toBe(true);
  });

  it('CF-CON-01-03 · el catálogo se organiza en los elementos del PCGE', async () => {
    const response = await listar().expect(200);
    const lista = response.body as Array<{ code: string; element: string; isActive: boolean }>;

    const elementos = new Set(lista.map((cuenta) => cuenta.element).filter(Boolean));
    expect(elementos.size).toBeGreaterThanOrEqual(5);
    for (const esperado of ['Activo', 'Pasivo', 'Patrimonio', 'Gastos', 'Ingresos']) {
      expect(elementos.has(esperado)).toBe(true);
    }

    // El seed no deja cuentas inactivas.
    const inactivas = lista.filter((cuenta) => cuenta.isActive === false);
    expect(inactivas).toHaveLength(0);
  });

  it('CF-CON-01-04 · el alta valida datos obligatorios y permite crear una cuenta divisionaria', async () => {
    // Sin cuerpo: 400 de validación.
    const sinDatos = await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(sinDatos.status).toBe(400);

    // Código con formato inválido: 400.
    const codigoInvalido = await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'ABC', name: 'Cuenta inválida' });
    expect(codigoInvalido.status).toBe(400);

    // Alta válida de una subcuenta.
    const alta = await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: codigoNuevo, name: `Cuenta funcional ${runSuffix}`, parentCode: '10' })
      .expect(201);

    expect(alta.body.code).toBe(codigoNuevo);
    expect(alta.body.name).toBe(`Cuenta funcional ${runSuffix}`);
    expect(alta.body.isActive).toBe(true);

    const creada = await ctx.prisma.accountingAccount.findUnique({
      where: { code: codigoNuevo },
    });
    expect(creada).not.toBeNull();
  });

  it('CF-CON-01-05 · la edición cambia nombre y estado, pero rechaza un elemento fuera del PCGE', async () => {
    const renombrada = await http()
      .patch(`${base}/${codigoNuevo}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: `Cuenta editada ${runSuffix}` })
      .expect(200);

    expect(renombrada.body.account.name).toBe(`Cuenta editada ${runSuffix}`);

    const inactiva = await http()
      .patch(`${base}/${codigoNuevo}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ isActive: false })
      .expect(200);
    expect(inactiva.body.account.isActive).toBe(false);

    // Un elemento que no existe en el PCGE se rechaza.
    const invalida = await http()
      .patch(`${base}/${codigoNuevo}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ element: 'Elemento inventado' });
    expect(invalida.status).toBe(400);

    // Con includeInactive la cuenta inactiva sigue visible.
    const conInactivas = await listar(true).expect(200);
    const encontrada = (conInactivas.body as Array<{ code: string; isActive: boolean }>).find(
      (cuenta) => cuenta.code === codigoNuevo,
    );
    expect(encontrada).toBeTruthy();
    expect(encontrada!.isActive).toBe(false);
  });
});
