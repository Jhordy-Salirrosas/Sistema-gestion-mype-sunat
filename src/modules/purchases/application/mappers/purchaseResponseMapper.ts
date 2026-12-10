import { UnauthorizedException } from '@nestjs/common';

/**
 * Valida que el identificador de empresa esté presente en el contexto autenticado.
 */
export function requirePurchaseCompanyId(companyId?: string): string {
  if (!companyId) {
    throw new UnauthorizedException('Identificador de empresa requerido.');
  }
  return companyId;
}

/**
 * Mapea una compra nacional al formato de respuesta API compartido entre módulos.
 */
export function mapPurchaseRecord(
  purchase: any,
  options: { includeExtended?: boolean; includeItemsCount?: boolean } = {},
) {
  const { includeExtended = false, includeItemsCount = false } = options;
  const totalAmount = Number(purchase.total_amount);
  const paidAmount = Number(purchase.paid_amount ?? 0);
  const creditAmount = Number(purchase.credit_amount ?? 0);
  const pendingAmount = Math.max(0, Math.round((totalAmount - creditAmount - paidAmount) * 100) / 100);

  return {
    id: purchase.id,
    purchaseNumber: purchase.purchase_number,
    supplierDocNumber: purchase.supplier_doc_number,
    supplierName: purchase.supplier_name,
    documentTypeCode: purchase.document_type_code,
    documentSerial: purchase.document_serial,
    documentNumber: purchase.document_number,
    issueDate: purchase.issue_date,
    createdAt: purchase.created_at,
    pricesIncludeIgv: purchase.prices_include_igv === true,
    warehouseCode: purchase.warehouse_code,
    ...(includeExtended
      ? {
          currencyCode: purchase.currency_code ?? 'PEN',
          exchangeRate: Number(purchase.exchange_rate ?? 1),
        }
      : {}),
    netAmount: Number(purchase.net_amount),
    igvAmount: Number(purchase.igv_amount),
    totalAmount,
    ...(includeExtended ? { paidAmount, creditAmount, pendingAmount } : {}),
    status: purchase.status,
    receptionStatus: purchase.reception_status ?? 'RECIBIDA',
    hasDifferences: purchase.has_differences === true,
    notes: purchase.notes,
    responsible: purchase.responsible,
    ...(purchase.is_import_order
      ? {
          isImportOrder: true,
          importOrderStatus: purchase.import_order_status,
          incoterm: purchase.incoterm,
          portOfOrigin: purchase.port_of_origin,
          portOfDestination: purchase.port_of_destination,
          transportMode: purchase.transport_mode,
          proformaNumber: purchase.proforma_number,
          purchaseDocNumber: purchase.purchase_doc_number,
          purchaseDocUrl: purchase.purchase_doc_url,
          purchaseConfirmedAt: purchase.purchase_confirmed_at,
          purchaseConfirmedBy: purchase.purchase_confirmed_by,
          quotationNumber: purchase.quotation_number,
          awardReason: purchase.award_reason,
          supplierEmail: purchase.supplier_email,
          supplierPhone: purchase.supplier_phone,
          supplierAddress: purchase.supplier_address,
          supplierBankName: purchase.supplier_bank_name,
          supplierBankSwift: purchase.supplier_bank_swift,
          supplierBankIban: purchase.supplier_bank_iban,
          supplierBankAccount: purchase.supplier_bank_account,
          supplierBankCurrency: purchase.supplier_bank_currency,
          totalFob: purchase.total_fob,
          estimatedFreight: purchase.estimated_freight,
          estimatedInsurance: purchase.estimated_insurance,
          documents: purchase.documents ?? [],
        }
      : {}),
    ...(includeItemsCount ? { itemsCount: purchase.items.length } : {}),
    items: (purchase.items ?? []).map((item: any) => ({
      id: item.id,
      sku: item.sku,
      description: item.description,
      quantity: Number(item.quantity),
      receivedQuantity: Number(item.received_quantity ?? item.quantity),
      unitCost: Number(item.unit_cost),
      subtotal: Number(item.subtotal),
      igvAmount: Number(item.igv_amount),
      totalAmount: Number(item.total_amount),
    })),
  };
}

/**
 * Mapea el listado de compras nacionales al formato de respuesta paginado.
 */
export function mapPurchasesListResponse(purchases: any[], includeExtended = false) {
  return {
    total: purchases.length,
    items: purchases.map((purchase) =>
      mapPurchaseRecord(purchase, { includeExtended, includeItemsCount: true }),
    ),
  };
}

