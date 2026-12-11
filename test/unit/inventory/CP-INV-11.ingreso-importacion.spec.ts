import { ProcessImportCostOrderUseCase } from '../../../src/modules/inventory/application/use-cases/processImportCostOrderUseCase';
import { ImportCostApprovedEventListener } from '../../../src/modules/inventory/application/listeners/importCostApprovedEventListener';
import { InventoryWarehouseEntity } from '../../../src/modules/inventory/domain/entities/inventoryWarehouseEntity';
import { InventoryProductEntity } from '../../../src/modules/inventory/domain/entities/inventoryProductEntity';

describe('CP-INV-11 | Procesar Ingreso por Importación (Op. 18)', () => {
  it('CP-INV-11-01 | Escenario principal: procesa mercadería nacionalizada Op. 18 con DUA Tipo 50 y genera asiento 201/421', async () => {
    const warehouse = new InventoryWarehouseEntity({
      id: 'wh-1',
      companyId: 'comp-100',
      warehouseCode: 'ALM-01',
      sunatEstablishmentCode: '0000',
      description: 'Almacén Central',
    });
    const product = new InventoryProductEntity({
      id: 'prod-lap',
      companyId: 'comp-100',
      sku: 'LAP-001',
      description: 'Laptop Gamer 16GB',
      sunatTypeCode: '01',
      sunatUnitCode: 'NIU',
    });

    const movementRepoMock = {
      findBySourceReference: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((m) => Promise.resolve(m)),
    };
    const balanceRepoMock = {
      findByWarehouseAndProduct: jest.fn().mockResolvedValue(null),
      upsertBalance: jest.fn().mockImplementation((b) => Promise.resolve(b)),
    };
    const useCase = new ProcessImportCostOrderUseCase(
      { findByCode: jest.fn().mockResolvedValue(warehouse), ensureDefaultWarehouse: jest.fn().mockResolvedValue(warehouse) } as any,
      { findOrCreateBySku: jest.fn().mockResolvedValue(product) } as any,
      balanceRepoMock as any,
      movementRepoMock as any,
    );

    const res = await useCase.execute({
      companyId: 'comp-100',
      shipmentId: 'ship-101',
      damNumber: '118-2026-10-000555',
      items: [
        {
          sku: 'LAP-001',
          description: 'Laptop Gamer 16GB',
          receivedQuantity: 50,
          unitLandedCostPen: 3500.5,
          destinationType: 'MERCADERIA',
        },
      ],
    });
    expect(res.processedMovements).toBe(1);
    expect(movementRepoMock.create).toHaveBeenCalledWith(
      expect.objectContaining({ operationTypeCode: '18', documentTypeCode: '50' }),
    );
  });

  it('CP-INV-11-02 | Escenario alternativo: omite activos fijos de Kardex comercial y evita duplicados por idempotencia', async () => {
    const warehouse = new InventoryWarehouseEntity({
      id: 'wh-1',
      companyId: 'comp-100',
      warehouseCode: 'ALM-01',
      description: 'Almacén Central',
    });
    const product = new InventoryProductEntity({
      id: 'prod-lap',
      companyId: 'comp-100',
      sku: 'LAP-001',
      description: 'Laptop',
      sunatTypeCode: '01',
      sunatUnitCode: 'NIU',
    });
    const movementRepoMock = {
      findBySourceReference: jest.fn().mockResolvedValue({ id: 'already-created' }),
      create: jest.fn(),
    };
    const useCase = new ProcessImportCostOrderUseCase(
      { findByCode: jest.fn().mockResolvedValue(warehouse), ensureDefaultWarehouse: jest.fn().mockResolvedValue(warehouse) } as any,
      { findOrCreateBySku: jest.fn().mockResolvedValue(product) } as any,
      { findByWarehouseAndProduct: jest.fn(), upsertBalance: jest.fn() } as any,
      movementRepoMock as any,
    );

    const res = await useCase.execute({
      companyId: 'comp-100',
      shipmentId: 'ship-101',
      damNumber: '118-2026-10-000555',
      items: [
        { sku: 'SRV-001', description: 'Servidor', receivedQuantity: 1, unitLandedCostPen: 5000, destinationType: 'ACTIVO_FIJO' },
        { sku: 'LAP-001', description: 'Laptop', receivedQuantity: 10, unitLandedCostPen: 2000, destinationType: 'MERCADERIA' },
      ],
    });
    expect(res.processedMovements).toBe(0);
    expect(res.skippedFixedAssets).toBe(1);
    expect(movementRepoMock.create).not.toHaveBeenCalled();
  });

  it('CP-INV-11-03 | Escenario de error: listener de evento propaga fallo crítico de Kardex sin silenciarlo', async () => {
    let handler: ((event: any) => Promise<void>) | undefined;
    const publisher = { on: jest.fn((_name: string, cb: any) => { handler = cb; }) };
    const process = { execute: jest.fn().mockRejectedValue(new Error('Fallo en Kardex')) };
    const listener = new ImportCostApprovedEventListener(
      process as any,
      publisher as any,
      { accountingEntry: { findFirst: jest.fn().mockResolvedValue(null) } } as any,
      { execute: jest.fn() } as any,
    );
    listener.onModuleInit();

    await expect(
      handler!({
        payload: {
          companyId: 'comp-1',
          shipmentId: 'ship-1',
          declarationId: 'dam-1',
          approvedAt: new Date('2026-11-05T00:00:00.000Z'),
          totalInventoryCostPen: 1500,
          costItems: [{ productCode: 'CEM-001', commercialDescription: 'Cemento', quantity: 10, unitLandedCostPen: 150, destinationType: 'MERCADERIA' }],
        },
      }),
    ).rejects.toThrow('Fallo en Kardex');
  });
});
