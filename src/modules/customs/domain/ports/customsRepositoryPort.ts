import { CustomsDeclarationEntity } from '../entities/customsDeclarationEntity';
import { CustomsItemEntity } from '../entities/customsItemEntity';

export interface KardexMovementRecord {
  id?: string;
  companyId: string;
  movementDate: Date;
  movementType: 'INGRESO_IMPORTACION' | 'SALIDA_VENTA' | 'AJUSTE_INVENTARIO';
  itemCode: string;
  description: string;
  sourceReferenceId?: string | null;
  quantityIn: number;
  unitCostIn: number;
  totalCostIn: number;
  quantityOut: number;
  unitCostOut: number;
  totalCostOut: number;
  finalStockQuantity: number;
  finalAverageUnitCost: number;
  finalTotalInventoryValue: number;
  createdAt?: Date;
}

export interface CustomsDeclarationSummary {
  id: string;
  shipmentId?: string | null;
  shipmentNumber?: string | null;
  shipmentStatus?: string | null;
  duaNumber: string;
  customsAgencyCode: string;
  regimeCode?: string;
  dispatchMode?: string;
  correlativeNumber?: string;
  channel?: string | null;
  transportDocNumber?: string | null;
  manifestNumber?: string | null;
  numerationDate: Date;
  fobValueUsd?: number;
  freightValueUsd?: number;
  insuranceValueUsd?: number;
  cifValueUsd: number;
  exchangeRate?: number;
  cifValuePen: number;
  adValoremAmountPen?: number;
  igvIpmAmountPen?: number;
  perceptionAmountPen?: number;
  totalCustomsTaxesPen: number;
  pendingDebtPen?: number;
  supplierName?: string | null;
  supplierTaxId?: string | null;
  supplierCountry?: string | null;
  commercialInvoiceNumber?: string | null;
  incoterm?: string | null;
  status: string;
  itemsCount: number;
  items?: CustomsItemEntity[];
  settlements?: Array<{
    id: string;
    settlement_type: string;
    settlement_number: string;
    tax_code: string;
    amount_usd: number;
    amount_pen: number;
    cda_number?: string | null;
    status: string;
    due_date?: Date;
    paid_at?: Date | null;
  }>;
  createdAt: Date;
}

export const CUSTOMS_REPOSITORY_PORT = Symbol('CUSTOMS_REPOSITORY_PORT');

export interface ICustomsRepositoryPort {
  saveDeclarationWithItemsAndKardex(
    declaration: CustomsDeclarationEntity,
    items: CustomsItemEntity[],
    kardexMovements: KardexMovementRecord[],
  ): Promise<CustomsDeclarationEntity>;

  findDeclarationById(
    id: string,
    companyId: string,
  ): Promise<CustomsDeclarationEntity | null>;

  findDeclarationsByCompany(
    companyId: string,
  ): Promise<CustomsDeclarationSummary[]>;

  findKardexMovementsByCompany(
    companyId: string,
  ): Promise<KardexMovementRecord[]>;

  findLatestKardexMovementByItem(
    companyId: string,
    itemCode: string,
  ): Promise<KardexMovementRecord | null>;

  registerKardexMovements(
    movements: KardexMovementRecord[],
    declarationId?: string,
  ): Promise<void>;

  updateDeclarationChannel?(
    id: string,
    companyId: string,
    channel: string,
  ): Promise<void>;
}
