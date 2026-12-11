import { PrismaCustomsShipmentRepository } from '../../../src/modules/customs/infrastructure/persistence/prismaCustomsShipmentRepository';
import { ShipmentStatus } from '../../../src/modules/customs/domain/enums/shipmentStatus.enum';

function createPrismaMock() {
  return {
    customsShipment: {
      create: jest.fn().mockResolvedValue({ id: 'sh1' }),
      update: jest.fn().mockResolvedValue({ id: 'sh1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    customsDocument: {
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'cd1' }),
      create: jest.fn().mockResolvedValue({ id: 'cd1' }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    customsBroker: {
      findUnique: jest.fn().mockResolvedValue({ id: 'b1' }),
    },
    importOrder: {
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'o1' }),
    },
    importOrderDocument: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'od1' }),
    },
    customsEvent: {
      create: jest.fn().mockResolvedValue({ id: 'ce1' }),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
}

describe('PrismaCustomsShipmentRepository (ramas completas)', () => {
  it('cubre createShipment, updateShipmentStatus, findShipmentById/Number, listShipments, addDocument/Event', async () => {
    const prisma = createPrismaMock();
    const repo = new PrismaCustomsShipmentRepository(prisma as never);

    await repo.createShipment({ companyId: 'c1', shipmentNumber: 'EXP-1' } as never);
    await repo.updateShipmentStatus('sh1', 'c1', ShipmentStatus.EN_TRANSITO);

    prisma.customsShipment.findFirst.mockResolvedValueOnce(null);
    expect(await repo.findShipmentById('sh1', 'c1')).toBeNull();

    prisma.customsShipment.findFirst.mockResolvedValueOnce({
      id: 'sh1',
      supplier: { business_name: 'Acme', port_origin: 'CNSHA', bl_number: 'BL1' },
      customs_broker: { business_name: 'Broker' },
      orders: [{ order_number: 'OC-1', port_of_origin: 'CNSHA', port_of_destination: 'CALLAO' }],
      documents: [{ document_type: 'TRA', document_number: 'BL-DOC' }],
    });
    const enriched = await repo.findShipmentById('sh1', 'c1');
    expect(enriched.supplier_name).toBe('Acme');
    expect(enriched.transport_doc_number).toBe('BL-DOC');

    prisma.customsShipment.findFirst.mockResolvedValueOnce({
      id: 'sh2',
      supplier: null,
      orders: [],
      documents: [],
    });
    await repo.findShipmentById('sh2', 'c1');

    await repo.findShipmentByNumber('EXP-1', 'c1');

    prisma.customsShipment.findMany.mockResolvedValueOnce([{ id: 'sh1' }]);
    prisma.customsShipment.count.mockResolvedValueOnce(1);
    const listed = await repo.listShipments({ companyId: 'c1', status: 'EN_TRANSITO' as never, search: 'EXP' });
    expect(listed.total).toBe(1);
    await repo.listShipments({ companyId: 'c1' });

    await repo.addDocument({ shipmentId: 'sh1', documentType: 'TRA', documentNumber: 'BL1', issueDate: new Date(), issuerName: 'Maersk', storageUrl: '' });
    await repo.addEvent({ shipmentId: 'sh1', eventType: 'ARRIBO', eventTimestamp: new Date(), eventValue: 'OK', referenceCode: 'R1', registeredBy: 'U1' });
    await repo.getShipmentEvents('sh1');
    await repo.getShipmentDocuments('sh1');
  });

  it('cubre updateShipmentDetails, findDuplicateBlNumber, findBrokerById y syncLinkedOrderFromShipment', async () => {
    const prisma = createPrismaMock();
    const repo = new PrismaCustomsShipmentRepository(prisma as never);

    // updateShipmentDetails creando BL nuevo
    prisma.customsDocument.findFirst.mockResolvedValueOnce(null);
    await repo.updateShipmentDetails('sh1', 'c1', {
      customsBrokerId: 'b1',
      destinationCustoms: '118',
      etdDate: new Date(),
      etaDate: new Date(),
      blNumber: 'COSU123456',
      issuerName: 'Cosco',
    });

    // updateShipmentDetails actualizando BL existente sin campos de shipment
    prisma.customsDocument.findFirst.mockResolvedValueOnce({ id: 'cd1', issuer_name: 'Old' });
    await repo.updateShipmentDetails('sh1', 'c1', { blNumber: 'COSU999999' });

    // findDuplicateBlNumber
    prisma.customsDocument.findFirst.mockResolvedValueOnce({ shipment: { shipment_number: 'EXP-9' } });
    expect(await repo.findDuplicateBlNumber('BL1', 'sh1', 'c1')).toBe('EXP-9');
    prisma.customsDocument.findFirst.mockResolvedValueOnce(null);
    expect(await repo.findDuplicateBlNumber('BL1', 'sh1', 'c1')).toBeNull();

    // findBrokerById
    expect(await repo.findBrokerById('b1')).toEqual({ id: 'b1' });
    const repoNoBroker = new PrismaCustomsShipmentRepository({} as never);
    expect(await repoNoBroker.findBrokerById('b1')).toBeNull();

    // syncLinkedOrderFromShipment en distintas etapas
    await repoNoBroker.syncLinkedOrderFromShipment('sh1', 'c1', { stageIndex: 3 });

    prisma.importOrder.findFirst.mockResolvedValueOnce(null);
    await repo.syncLinkedOrderFromShipment('sh1', 'c1', { stageIndex: 3 });

    for (const stageIndex of [3, 5, 7, 10, 13, 1]) {
      prisma.importOrder.findFirst.mockResolvedValueOnce({ id: 'o1', current_stage_index: 0, status: 'CONFIRMADA', current_stage: 'Solicitud' });
      prisma.importOrderDocument.findFirst.mockResolvedValueOnce(null);
      await repo.syncLinkedOrderFromShipment('sh1', 'c1', {
        stageIndex,
        stageName: 'Etapa',
        documentType: 'BL',
        documentNumber: 'BL-1',
      });
    }
  });
});
