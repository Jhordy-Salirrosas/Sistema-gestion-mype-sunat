import { CustomsPrismaMapper } from '../../../src/modules/customs/infrastructure/persistence/customsPrismaMapper';
import { CustomsDeclarationEntity } from '../../../src/modules/customs/domain/entities/customsDeclarationEntity';
import { CustomsItemEntity } from '../../../src/modules/customs/domain/entities/customsItemEntity';

describe('CustomsPrismaMapper', () => {
  const baseDeclRow = {
    id: 'd1',
    company_id: 'c1',
    shipment_id: 's1',
    dua_number: '118-2026-10-000123',
    customs_agency_code: '118',
    regime_code: '10',
    dispatch_mode: '10',
    channel: 'VERDE',
    transport_doc_number: 'BL-001',
    manifest_number: 'MAN-001',
    numeration_date: new Date('2026-10-01'),
    fob_value_usd: 1000,
    freight_value_usd: 100,
    insurance_value_usd: 20,
    cif_value_usd: 1120,
    exchange_rate: 3.8,
    cif_value_pen: 4256,
    ad_valorem_rate: 0.06,
    ad_valorem_amount_pen: 255.36,
    igv_rate: 0.16,
    ipm_rate: 0.02,
    igv_ipm_amount_pen: 812.04,
    perception_rate: 0.035,
    perception_amount_pen: 186.32,
    total_customs_taxes_pen: 1253.72,
    status: 'NUMERADA',
    dua_pdf_storage_url: 'https://cdn.example/dua.pdf',
    created_at: new Date('2026-10-01'),
    updated_at: new Date('2026-10-02'),
  };

  const baseItemRow = {
    id: 'it1',
    declaration_id: 'd1',
    item_order: 1,
    series_order: 1,
    product_code: 'P001',
    hs_code: '8471300000',
    commercial_description: 'Laptop',
    goods_state: 'NUEVO',
    quantity: 2,
    unit_code: 'NIU',
    net_weight_kg: 3.5,
    gross_weight_kg: 4.2,
    fob_unit_usd: 500,
    fob_total_usd: 1000,
    allocated_cif_pen: 4256,
    allocated_duties_pen: 255.36,
    allocated_local_cost_pen: 150,
    landed_cost_unit_pen: 2330.68,
    final_landed_cost_unit_pen: 2400,
  };

  it('mapea declaración e ítems con campos completos y opcionales nulos', () => {
    const item = CustomsPrismaMapper.toDomainItem(baseItemRow as never, 'ITEM-1');
    expect(item.itemCode).toBe('ITEM-1');
    expect(item.netWeightKg).toBe(3.5);
    expect(item.finalLandedCostUnitPen).toBe(2400);

    const itemNulos = CustomsPrismaMapper.toDomainItem({
      ...baseItemRow,
      net_weight_kg: null,
      gross_weight_kg: null,
      allocated_local_cost_pen: null,
      final_landed_cost_unit_pen: null,
    } as never);
    expect(itemNulos.netWeightKg).toBeNull();
    expect(itemNulos.grossWeightKg).toBeNull();
    expect(itemNulos.allocatedLocalCostPen).toBe(0);
    expect(itemNulos.finalLandedCostUnitPen).toBe(2330.68);

    const decl = CustomsPrismaMapper.toDomainDeclaration(baseDeclRow as never, [item]);
    expect(decl.duaNumber).toBe('118-2026-10-000123');
    expect(decl.items).toHaveLength(1);

    const declDefaultItems = CustomsPrismaMapper.toDomainDeclaration(baseDeclRow as never);
    expect(declDefaultItems.items).toEqual([]);
  });

  it('mapea summary con shipment, settlements y defaults', () => {
    const summaryFull = CustomsPrismaMapper.toDomainSummary({
      ...baseDeclRow,
      _count: { items: 2 },
      items: [baseItemRow as never],
      shipment: {
        shipment_number: 'IMP-001',
        status: 'EN_ADUANA',
        incoterm: 'FOB',
        supplier: { business_name: 'Acme', tax_id: 'TAX-1', country_code: 'CN' },
        orders: [{ supplier_name: 'Fallback', supplier_tax_id: 'FTAX', supplier_country: 'US' }],
        documents: [
          { document_type: 'TRA', document_number: 'BL-DOC' },
          { document_type: 'FAC', document_number: 'INV-DOC' },
        ],
      },
      settlements: [
        { id: 'st1', settlement_type: 'TRIBUTO', settlement_number: 'S1', tax_code: '1011', amount_usd: 100, amount_pen: 380, cda_number: 'CDA1', status: 'PENDIENTE', due_date: new Date('2026-10-10'), paid_at: null },
        { id: 'st2', settlement_type: 'PERCEPCION', settlement_number: 'S2', tax_code: '1012', amount_usd: null, amount_pen: null, cda_number: null, status: 'PAGADA', due_date: new Date('2026-10-10'), paid_at: new Date('2026-10-05') },
      ],
    });
    expect(summaryFull.pendingDebtPen).toBe(380);
    expect(summaryFull.commercialInvoiceNumber).toBe('INV-DOC');
    expect(summaryFull.supplierName).toBe('Acme');
    expect(summaryFull.correlativeNumber).toBe('000123');

    const summaryMin = CustomsPrismaMapper.toDomainSummary({
      id: 'd2',
      dua_number: '',
      customs_agency_code: '118',
      numeration_date: new Date('2026-10-01'),
      cif_value_usd: 100,
      cif_value_pen: 380,
      total_customs_taxes_pen: null,
      status: 'BORRADOR',
      created_at: new Date('2026-10-01'),
      transport_doc_number: null,
      shipment: {
        orders: [{ supplier_name: 'OrderSup', supplier_tax_id: 'OTAX', supplier_country: 'US' }],
        documents: [{ document_type: 'TRA', document_number: 'BL-FALLBACK' }],
      },
    });
    expect(summaryMin.regimeCode).toBe('10');
    expect(summaryMin.transportDocNumber).toBe('BL-FALLBACK');
    expect(summaryMin.supplierName).toBe('OrderSup');
    expect(summaryMin.pendingDebtPen).toBe(0);
    expect(summaryMin.itemsCount).toBe(0);

    const summaryEmpty = CustomsPrismaMapper.toDomainSummary({
      id: 'd3',
      dua_number: '118-2026-10-1',
      customs_agency_code: '118',
      numeration_date: new Date('2026-10-01'),
      cif_value_usd: 100,
      cif_value_pen: 380,
      total_customs_taxes_pen: 50,
      status: 'BORRADOR',
      created_at: new Date('2026-10-01'),
      items: [baseItemRow as never],
    });
    expect(summaryEmpty.itemsCount).toBe(1);
    expect(summaryEmpty.pendingDebtPen).toBe(50);
    expect(summaryEmpty.transportDocNumber).toBeNull();
  });

  it('mapea kardex y payloads toPrisma*', () => {
    const kardex = CustomsPrismaMapper.toDomainKardex({
      id: 'k1',
      company_id: 'c1',
      movement_date: new Date('2026-10-01'),
      movement_type: 'INGRESO_IMPORTACION',
      item_code: 'P001',
      description: 'Laptop',
      source_reference_id: 'd1',
      quantity_in: 2,
      unit_cost_in: 100,
      total_cost_in: 200,
      quantity_out: 0,
      unit_cost_out: 0,
      total_cost_out: 0,
      final_stock_quantity: 2,
      final_average_unit_cost: 100,
      final_total_inventory_value: 200,
      created_at: new Date('2026-10-01'),
    } as never);
    expect(kardex.totalCostIn).toBe(200);

    const prismaKardex = CustomsPrismaMapper.toPrismaKardexCreate(kardex, 'd1');
    expect(prismaKardex.source_reference_id).toBe('d1');

    const declEntity = new CustomsDeclarationEntity({
      id: 'd1',
      companyId: 'c1',
      shipmentId: undefined as never,
      duaNumber: '118-2026-10-000123',
      customsAgencyCode: '118',
      regimeCode: '10',
      dispatchMode: undefined as never,
      channel: undefined as never,
      transportDocNumber: undefined as never,
      manifestNumber: undefined as never,
      numerationDate: new Date('2026-10-01'),
      fobValueUsd: 1000,
      freightValueUsd: 100,
      insuranceValueUsd: 20,
      cifValueUsd: 1120,
      exchangeRate: 3.8,
      cifValuePen: 4256,
      adValoremRate: 0.06,
      adValoremAmountPen: 255.36,
      igvRate: 0.16,
      ipmRate: 0.02,
      igvIpmAmountPen: 812.04,
      perceptionRate: 0.035,
      perceptionAmountPen: 186.32,
      totalCustomsTaxesPen: 1253.72,
      status: 'NUMERADA' as never,
      duaPdfStorageUrl: null,
      items: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const declCreate = CustomsPrismaMapper.toPrismaDeclarationCreate(declEntity);
    expect(declCreate.channel).toBe('PENDIENTE');
    expect(declCreate.dispatch_mode).toBe('10');

    const itemEntity = new CustomsItemEntity({
      id: 'it1',
      declarationId: 'd1',
      itemOrder: 1,
      seriesOrder: undefined as never,
      productCode: undefined as never,
      hsCode: '8471300000',
      commercialDescription: 'Laptop',
      goodsState: undefined as never,
      quantity: 2,
      unitCode: 'NIU',
      netWeightKg: null,
      grossWeightKg: null,
      fobUnitUsd: 500,
      fobTotalUsd: 1000,
      allocatedCifPen: 4256,
      allocatedDutiesPen: 255.36,
      allocatedLocalCostPen: undefined as never,
      landedCostUnitPen: 2330.68,
      finalLandedCostUnitPen: undefined as never,
    });
    const itemCreate = CustomsPrismaMapper.toPrismaItemCreate(itemEntity, 'd1');
    expect(itemCreate.goods_state).toBe('NUEVO');
    expect(itemCreate.allocated_local_cost_pen).toBe(0);
    expect(itemCreate.final_landed_cost_unit_pen).toBe(2330.68);
  });
});
