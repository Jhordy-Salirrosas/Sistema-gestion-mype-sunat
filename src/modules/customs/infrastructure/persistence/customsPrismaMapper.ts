import {
  CustomsDeclarationEntity,
  CustomsDeclarationStatus,
} from '../../domain/entities/customsDeclarationEntity';
import { CustomsItemEntity } from '../../domain/entities/customsItemEntity';
import type {
  CustomsDeclarationSummary,
  KardexMovementRecord,
} from '../../domain/ports/customsRepositoryPort';

import {
  PrismaCustomsDeclarationRow,
  PrismaCustomsItemRow,
  PrismaKardexMovementRow,
} from './customsPrismaTypes';

export type {
  PrismaCustomsDeclarationRow,
  PrismaCustomsItemRow,
  PrismaKardexMovementRow,
};

export class CustomsPrismaMapper {
  static toDomainDeclaration(
    row: PrismaCustomsDeclarationRow,
    items: CustomsItemEntity[] = [],
  ): CustomsDeclarationEntity {
    return new CustomsDeclarationEntity({
      id: row.id,
      companyId: row.company_id,
      shipmentId: row.shipment_id,
      duaNumber: row.dua_number,
      customsAgencyCode: row.customs_agency_code,
      regimeCode: row.regime_code,
      dispatchMode: row.dispatch_mode,
      channel: row.channel,
      transportDocNumber: row.transport_doc_number,
      manifestNumber: row.manifest_number,
      numerationDate: row.numeration_date,
      fobValueUsd: Number(row.fob_value_usd),
      freightValueUsd: Number(row.freight_value_usd),
      insuranceValueUsd: Number(row.insurance_value_usd),
      cifValueUsd: Number(row.cif_value_usd),
      exchangeRate: Number(row.exchange_rate),
      cifValuePen: Number(row.cif_value_pen),
      adValoremRate: Number(row.ad_valorem_rate),
      adValoremAmountPen: Number(row.ad_valorem_amount_pen),
      igvRate: Number(row.igv_rate),
      ipmRate: Number(row.ipm_rate),
      igvIpmAmountPen: Number(row.igv_ipm_amount_pen),
      perceptionRate: Number(row.perception_rate),
      perceptionAmountPen: Number(row.perception_amount_pen),
      totalCustomsTaxesPen: Number(row.total_customs_taxes_pen),
      status: row.status as CustomsDeclarationStatus,
      duaPdfStorageUrl: row.dua_pdf_storage_url,
      items,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  static toDomainItem(row: PrismaCustomsItemRow, itemCode?: string): CustomsItemEntity {
    return new CustomsItemEntity({
      id: row.id,
      declarationId: row.declaration_id,
      itemOrder: row.item_order,
      seriesOrder: row.series_order,
      productCode: row.product_code,
      itemCode,
      hsCode: row.hs_code,
      commercialDescription: row.commercial_description,
      goodsState: row.goods_state,
      quantity: Number(row.quantity),
      unitCode: row.unit_code,
      netWeightKg: row.net_weight_kg ? Number(row.net_weight_kg) : null,
      grossWeightKg: row.gross_weight_kg ? Number(row.gross_weight_kg) : null,
      fobUnitUsd: Number(row.fob_unit_usd),
      fobTotalUsd: Number(row.fob_total_usd),
      allocatedCifPen: Number(row.allocated_cif_pen),
      allocatedDutiesPen: Number(row.allocated_duties_pen),
      allocatedLocalCostPen: row.allocated_local_cost_pen ? Number(row.allocated_local_cost_pen) : 0,
      landedCostUnitPen: Number(row.landed_cost_unit_pen),
      finalLandedCostUnitPen: row.final_landed_cost_unit_pen ? Number(row.final_landed_cost_unit_pen) : Number(row.landed_cost_unit_pen),
    });
  }

  static toDomainSummary(row: {
    id: string;
    dua_number: string;
    customs_agency_code: string;
    regime_code?: string;
    dispatch_mode?: string;
    numeration_date: Date;
    cif_value_usd: unknown;
    cif_value_pen: unknown;
    total_customs_taxes_pen: unknown;
    status: string;
    _count?: { items: number };
    created_at: Date;
    shipment_id?: string | null;
    channel?: string | null;
    transport_doc_number?: string | null;
    manifest_number?: string | null;
    fob_value_usd?: unknown;
    freight_value_usd?: unknown;
    insurance_value_usd?: unknown;
    exchange_rate?: unknown;
    ad_valorem_amount_pen?: unknown;
    igv_ipm_amount_pen?: unknown;
    perception_amount_pen?: unknown;
    items?: PrismaCustomsItemRow[];
    shipment?: any;
    settlements?: any[];
  }): CustomsDeclarationSummary {
    const firstOrder =
      Array.isArray(row.shipment?.orders) && row.shipment.orders.length > 0
        ? row.shipment.orders[0]
        : null;
    const blDoc = Array.isArray(row.shipment?.documents)
      ? row.shipment.documents.find((d: any) => d.document_type === 'TRA')
      : null;
    const facDoc = Array.isArray(row.shipment?.documents)
      ? row.shipment.documents.find((d: any) => d.document_type === 'FAC')
      : null;
    const mappedSettlements = Array.isArray(row.settlements)
      ? row.settlements.map((s: any) => ({
          id: s.id,
          settlement_type: s.settlement_type,
          settlement_number: s.settlement_number,
          tax_code: s.tax_code,
          amount_usd: Number(s.amount_usd ?? 0),
          amount_pen: Number(s.amount_pen ?? 0),
          cda_number: s.cda_number ?? null,
          status: s.status,
          due_date: s.due_date,
          paid_at: s.paid_at ?? null,
        }))
      : undefined;
    const totalTaxes = Number(row.total_customs_taxes_pen ?? 0);
    const pendingDebtPen = mappedSettlements
      ? mappedSettlements
          .filter((s) => s.status !== 'PAGADA' && s.status !== 'ANULADA')
          .reduce((acc, s) => acc + s.amount_pen, 0)
      : totalTaxes;

    return {
      id: row.id,
      shipmentId: row.shipment_id ?? null,
      shipmentNumber: row.shipment?.shipment_number ?? null,
      shipmentStatus: row.shipment?.status ?? null,
      duaNumber: row.dua_number,
      customsAgencyCode: row.customs_agency_code,
      regimeCode: row.regime_code ?? '10',
      dispatchMode: row.dispatch_mode ?? '10',
      correlativeNumber: row.dua_number?.split('-')[3] ?? '',
      channel: row.channel ?? null,
      transportDocNumber: row.transport_doc_number || blDoc?.document_number || null,
      manifestNumber: row.manifest_number ?? null,
      numerationDate: row.numeration_date,
      fobValueUsd: Number(row.fob_value_usd ?? 0),
      freightValueUsd: Number(row.freight_value_usd ?? 0),
      insuranceValueUsd: Number(row.insurance_value_usd ?? 0),
      cifValueUsd: Number(row.cif_value_usd),
      exchangeRate: Number(row.exchange_rate ?? 3.82),
      cifValuePen: Number(row.cif_value_pen),
      adValoremAmountPen: Number(row.ad_valorem_amount_pen ?? 0),
      igvIpmAmountPen: Number(row.igv_ipm_amount_pen ?? 0),
      perceptionAmountPen: Number(row.perception_amount_pen ?? 0),
      totalCustomsTaxesPen: totalTaxes,
      pendingDebtPen: Number(pendingDebtPen.toFixed(2)),
      supplierName: row.shipment?.supplier?.business_name || firstOrder?.supplier_name || null,
      supplierTaxId: row.shipment?.supplier?.tax_id || firstOrder?.supplier_tax_id || null,
      supplierCountry: row.shipment?.supplier?.country_code || firstOrder?.supplier_country || null,
      commercialInvoiceNumber: facDoc?.document_number || null,
      incoterm: row.shipment?.incoterm || null,
      status: row.status,
      itemsCount: row._count?.items ?? row.items?.length ?? 0,
      items: row.items ? row.items.map((it) => this.toDomainItem(it)) : [],
      settlements: mappedSettlements,
      createdAt: row.created_at,
    };
  }

  static toDomainKardex(row: PrismaKardexMovementRow): KardexMovementRecord {
    return {
      id: row.id,
      companyId: row.company_id,
      movementDate: row.movement_date,
      movementType: row.movement_type as 'INGRESO_IMPORTACION' | 'SALIDA_VENTA' | 'AJUSTE_INVENTARIO',
      itemCode: row.item_code,
      description: row.description,
      sourceReferenceId: row.source_reference_id,
      quantityIn: Number(row.quantity_in),
      unitCostIn: Number(row.unit_cost_in),
      totalCostIn: Number(row.total_cost_in),
      quantityOut: Number(row.quantity_out),
      unitCostOut: Number(row.unit_cost_out),
      totalCostOut: Number(row.total_cost_out),
      finalStockQuantity: Number(row.final_stock_quantity),
      finalAverageUnitCost: Number(row.final_average_unit_cost),
      finalTotalInventoryValue: Number(row.final_total_inventory_value),
      createdAt: row.created_at,
    };
  }

  static toPrismaDeclarationCreate(declaration: CustomsDeclarationEntity) {
    return {
      company_id: declaration.companyId,
      shipment_id: declaration.shipmentId ?? null,
      dua_number: declaration.duaNumber,
      customs_agency_code: declaration.customsAgencyCode,
      regime_code: declaration.regimeCode,
      dispatch_mode: declaration.dispatchMode ?? '10',
      channel: (declaration.channel ?? 'PENDIENTE') as any,
      transport_doc_number: declaration.transportDocNumber ?? null,
      manifest_number: declaration.manifestNumber ?? null,
      numeration_date: declaration.numerationDate,
      fob_value_usd: declaration.fobValueUsd,
      freight_value_usd: declaration.freightValueUsd,
      insurance_value_usd: declaration.insuranceValueUsd,
      cif_value_usd: declaration.cifValueUsd,
      exchange_rate: declaration.exchangeRate,
      cif_value_pen: declaration.cifValuePen,
      ad_valorem_rate: declaration.adValoremRate,
      ad_valorem_amount_pen: declaration.adValoremAmountPen,
      igv_rate: declaration.igvRate,
      ipm_rate: declaration.ipmRate,
      igv_ipm_amount_pen: declaration.igvIpmAmountPen,
      perception_rate: declaration.perceptionRate,
      perception_amount_pen: declaration.perceptionAmountPen,
      total_customs_taxes_pen: declaration.totalCustomsTaxesPen,
      status: declaration.status,
      dua_pdf_storage_url: declaration.duaPdfStorageUrl,
    };
  }

  static toPrismaItemCreate(item: CustomsItemEntity, declarationId: string) {
    return {
      declaration_id: declarationId,
      item_order: item.itemOrder,
      series_order: item.seriesOrder ?? null,
      product_code: item.productCode ?? null,
      goods_state: item.goodsState ?? 'NUEVO',
      hs_code: item.hsCode,
      commercial_description: item.commercialDescription,
      quantity: item.quantity,
      unit_code: item.unitCode,
      net_weight_kg: item.netWeightKg ?? null,
      gross_weight_kg: item.grossWeightKg ?? null,
      fob_unit_usd: item.fobUnitUsd,
      fob_total_usd: item.fobTotalUsd,
      allocated_cif_pen: item.allocatedCifPen,
      allocated_duties_pen: item.allocatedDutiesPen,
      allocated_local_cost_pen: item.allocatedLocalCostPen ?? 0,
      landed_cost_unit_pen: item.landedCostUnitPen,
      final_landed_cost_unit_pen: item.finalLandedCostUnitPen ?? item.landedCostUnitPen,
    };
  }

  static toPrismaKardexCreate(movement: KardexMovementRecord, declarationId: string) {
    return {
      company_id: movement.companyId,
      movement_date: movement.movementDate,
      movement_type: movement.movementType,
      item_code: movement.itemCode,
      description: movement.description,
      source_reference_id: declarationId,
      quantity_in: movement.quantityIn,
      unit_cost_in: movement.unitCostIn,
      total_cost_in: movement.totalCostIn,
      quantity_out: movement.quantityOut,
      unit_cost_out: movement.unitCostOut,
      total_cost_out: movement.totalCostOut,
      final_stock_quantity: movement.finalStockQuantity,
      final_average_unit_cost: movement.finalAverageUnitCost,
      final_total_inventory_value: movement.finalTotalInventoryValue,
    };
  }
}

