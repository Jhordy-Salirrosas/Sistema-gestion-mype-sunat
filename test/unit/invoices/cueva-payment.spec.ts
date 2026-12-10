import { invoicePaymentAccount } from '../../../src/modules/invoices/application/services/invoicePaymentAccount';
import { InvoiceCommercialDefaultsService } from '../../../src/modules/invoices/application/services/invoiceCommercialDefaultsService';
import { fiscalToEmission } from '../../../src/modules/invoices/application/services/creationGuards';
import { traducirEmision } from '../../../src/modules/invoices/application/services/emitirComprobanteAdapter';
import { aDetalle, aListado, condicionesDePago, type FilaDetalle, type FilaListado } from '../../../src/modules/invoices/application/services/invoiceQueryMapper';
import { InvoiceStatus } from '../../../src/generated/client/enums';
const rules = [{ line_order: 1, account_code: '1041' }];
test.each(['YAPE','PLIN','TARJETA','TRANSFERENCIA','DEPOSITO','CHEQUE'])('%s usa COBRO bancario de la empresa', medio => {
  expect(invoicePaymentAccount('Contado', medio, rules, [])).toEqual({ codigo: '1041', nombre: `Cobro ${medio}` });
});
test('efectivo usa la misma caja PCGE de cobranzas y respeta el mapeo explícito', () => {
  expect(invoicePaymentAccount('Contado','EFECTIVO',rules,[])?.codigo).toBe('1011');
  expect(invoicePaymentAccount('Contado','YAPE',rules,[{ role_code: 'COBRO_YAPE', account_code: '10411' }])?.codigo).toBe('10411');
});
test('crédito y documentos sin medio conservan CXC; sin mapeo bancario no se presume una cuenta', () => {
  expect(invoicePaymentAccount('Credito','YAPE',rules,[])).toBeUndefined();
  expect(invoicePaymentAccount('Contado',undefined,rules,[])).toBeUndefined();
  expect(() => invoicePaymentAccount('Contado','TARJETA',[],[])).toThrow('Configure');
  expect(() => invoicePaymentAccount('Contado','YAPE',[],[{role_code:'COBRO_YAPE',account_code:'12121'}])).toThrow('Configure');
});
test('la entrada fiscal conserva medioPago al convertirse en emisión', () => {
  expect(fiscalToEmission({ tipo_comprobante:'01',serie:'F001',fecha_emision:'2026-11-16',ruc_emisor:'20000000001',payload_ubl:{ tipoComprobante:'01',serie:'F001',fechaEmision:'2026-11-16',rucEmisor:'20000000001',tipoMoneda:'PEN',formaPago:'Contado',medioPago:'YAPE',lineas:[{codigo:'SKU',cantidad:1,valorUnitario:100,afectacion:'10',unidad:'NIU'}] } } as never).medio_pago).toBe('YAPE');
});
test('configuración global valida catálogo y devuelve Contado sin fila', async () => {
  const db = { $queryRaw: jest.fn().mockResolvedValue([]), $executeRaw: jest.fn() };
  const svc = new InvoiceCommercialDefaultsService(db as never);
  expect(await svc.get('company')).toEqual({ forma_pago:'Contado',medio_pago:'EFECTIVO' });
  await expect(svc.save('company',{ forma_pago:'Crédito',medio_pago:'EFECTIVO' })).rejects.toThrow();
  expect(db.$executeRaw).not.toHaveBeenCalled();
});

test('traducirEmision conserva medioPago en Contado y lo omite cuando forma_pago es Credito', () => {
  const base = {
    tipo_comprobante: '01' as const,
    serie: 'F001',
    fecha_emision: '2026-11-16',
    customer_identity_type: '6' as const,
    customer_identity_number: '20100070970',
    customer_legal_name: 'CLIENTE DEMO S.A.C.',
    items: [{ descripcion: 'Servicio', cantidad: 1, valorUnitario: 100, afectacion: '10' as const, unidad: 'NIU' }],
  };
  const emisor = { ruc: '20601012341', razonSocial: 'EMISOR S.A.C.' };
  const contado = traducirEmision({ ...base, forma_pago: 'Contado', medio_pago: 'YAPE' }, emisor, 1).dto.payload_ubl as Record<string, unknown>;
  expect(contado.formaPago).toBe('Contado');
  expect(contado.medioPago).toBe('YAPE');
  expect(contado.m1PaymentAccountingVersion).toBe(1);

  const credito = traducirEmision(
    { ...base, forma_pago: 'Credito', medio_pago: 'YAPE', cuotas: [{ numero: 'Cuota001', monto: 118, vencimiento: '2026-12-16' }] },
    emisor,
    2,
  ).dto.payload_ubl as Record<string, unknown>;
  expect(credito.formaPago).toBe('Credito');
  expect(credito.medioPago).toBeUndefined();
  expect(credito.m1PaymentAccountingVersion).toBeUndefined();
});

test('condicionesDePago, aListado y aDetalle exponen medio_pago real sin inventar datos legacy', () => {
  expect(condicionesDePago({ formaPago: 'Contado', medioPago: 'YAPE' })).toEqual({
    forma_pago: 'Contado',
    medio_pago: 'YAPE',
    cuotas: [],
  });
  expect(condicionesDePago({ formaPago: 'Credito', medioPago: 'EFECTIVO', cuotas: [{ numero: 'Cuota001', monto: 118, vencimiento: '2026-12-01' }] })).toEqual({
    forma_pago: 'Credito',
    medio_pago: null,
    cuotas: [{ numero: 'Cuota001', monto: 118, vencimiento: '2026-12-01' }],
  });
  expect(condicionesDePago({ formaPago: 'Contado' })).toEqual({
    forma_pago: 'Contado',
    medio_pago: null,
    cuotas: [],
  });

  const fila: FilaListado = {
    id: 'inv-1',
    tipo_comprobante: '01',
    serie: 'F001',
    correlativo: 1,
    fecha_emision: new Date('2026-11-16T00:00:00Z'),
    estado: InvoiceStatus.ACEPTADO,
    monto_total: 118,
    currency_code: 'PEN',
    customer_identity_number: '20100070970',
    customer_legal_name: 'CLIENTE DEMO',
    sunat_response_code: '0',
    payload_ubl: { formaPago: 'Contado', medioPago: 'TRANSFERENCIA' },
  };
  expect(aListado(fila)).toMatchObject({ forma_pago: 'Contado', medio_pago: 'TRANSFERENCIA' });

  const detalle: FilaDetalle = {
    ...fila,
    ruc_emisor: '20601012341',
    taxable_operations: 100,
    total_igv: 18,
    cdr_sunat: null,
    created_at: new Date('2026-11-16T00:00:00Z'),
    updated_at: new Date('2026-11-16T00:00:00Z'),
    history: [],
  };
  expect(aDetalle(detalle)).toMatchObject({ forma_pago: 'Contado', medio_pago: 'TRANSFERENCIA' });
});
