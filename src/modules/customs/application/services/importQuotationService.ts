import {
  ConflictException,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../../../database/prismaService';
import {
  CreateImportQuotationDto,
  UpdateImportQuotationDto,
  AddProformaDto,
  UpdateProformaDto,
} from '../dto/importQuotationDto';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

@Injectable()
export class ImportQuotationService {
  constructor(private readonly prisma: PrismaService) {}

  async listQuotations(companyId: string, query?: { status?: string; search?: string }) {
    const where: any = { company_id: companyId };
    if (query?.status) where.status = query.status;
    if (query?.search) {
      where.OR = [
        { quotation_number: { contains: query.search, mode: 'insensitive' } },
        { title: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const rawQuotations = await this.prisma.importQuotation.findMany({
      where,
      include: {
        proformas: {
          include: {
            supplier: true,
            items: true,
          },
          orderBy: { created_at: 'asc' },
        },
        order: {
          select: { id: true, order_number: true, status: true },
        },
      },
      orderBy: { created_at: 'desc' },
      take: 100,
    });

    const enrichedQuotations = await this.enrichQuotationsWithHsCode(companyId, rawQuotations);

    return {
      total: enrichedQuotations.length,
      items: enrichedQuotations.map((q) => this.mapQuotation(q)),
    };
  }

  async getQuotationById(companyId: string, id: string) {
    const quotation = await this.prisma.importQuotation.findFirst({
      where: { id, company_id: companyId },
      include: {
        proformas: {
          include: {
            supplier: true,
            items: true,
          },
          orderBy: { created_at: 'asc' },
        },
        order: {
          select: { id: true, order_number: true, status: true },
        },
      },
    });

    if (!quotation) {
      throw new NotFoundException(`Cotización de importación "${id}" no encontrada.`);
    }

    const [enriched] = await this.enrichQuotationsWithHsCode(companyId, [quotation]);
    return this.mapQuotation(enriched);
  }

  async createQuotation(companyId: string, dto: CreateImportQuotationDto) {
    const targetIncoterm = dto.targetIncoterm?.trim().toUpperCase() || 'FOB';
    const targetCurrency = dto.targetCurrency?.trim().toUpperCase() || 'USD';
    await this.ensureActiveIncoterm(targetIncoterm);
    await this.ensureActiveCurrency(targetCurrency);

    const enrichedItems = await this.enrichItemsWithInventoryHsCode(companyId, dto.items || []);

    const now = new Date();
    const year = now.getFullYear();
    const count = await this.prisma.importQuotation.count({ where: { company_id: companyId } });
    const quotationNumber = `COT-${year}-${String(count + 1).padStart(4, '0')}`;

    const created = await this.prisma.importQuotation.create({
      data: {
        company_id: companyId,
        quotation_number: quotationNumber,
        title: dto.title.trim(),
        target_incoterm: targetIncoterm,
        target_currency: targetCurrency,
        notes: dto.notes?.trim() || null,
        items: enrichedItems as any,
        status: 'EN_NEGOCIACION',
      },
      include: {
        proformas: true,
      },
    });

    return this.mapQuotation(created);
  }

  async updateQuotation(companyId: string, id: string, dto: UpdateImportQuotationDto) {
    const existing = await this.prisma.importQuotation.findFirst({
      where: { id, company_id: companyId },
    });
    if (!existing) throw new NotFoundException('Cotización no encontrada.');

    if (dto.targetIncoterm) {
      await this.ensureActiveIncoterm(dto.targetIncoterm.trim().toUpperCase());
    }
    if (dto.targetCurrency) {
      await this.ensureActiveCurrency(dto.targetCurrency.trim().toUpperCase());
    }

    const enrichedUpdateItems =
      dto.items !== undefined
        ? await this.enrichItemsWithInventoryHsCode(companyId, dto.items)
        : undefined;

    const updated = await this.prisma.importQuotation.update({
      where: { id },
      data: {
        ...(dto.title ? { title: dto.title.trim() } : {}),
        ...(dto.targetIncoterm ? { target_incoterm: dto.targetIncoterm.toUpperCase() } : {}),
        ...(dto.targetCurrency ? { target_currency: dto.targetCurrency.toUpperCase() } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        ...(enrichedUpdateItems !== undefined ? { items: enrichedUpdateItems as any } : {}),
        ...(dto.status ? { status: dto.status } : {}),
      },
      include: {
        proformas: {
          include: { supplier: true, items: true },
        },
        order: {
          select: { id: true, order_number: true, status: true },
        },
      },
    });

    return this.mapQuotation(updated);
  }

  async addProforma(companyId: string, quotationId: string, dto: AddProformaDto) {
    const quotation = await this.prisma.importQuotation.findFirst({
      where: { id: quotationId, company_id: companyId },
    });
    if (!quotation) throw new NotFoundException('Cotización no encontrada.');
    if (quotation.status === 'ADJUDICADA') {
      throw new BadRequestException('No se pueden añadir proformas a una cotización ya adjudicada.');
    }

    const incotermCode = (dto.incoterm || 'FOB').trim().toUpperCase();
    const currencyCode = (dto.currencyCode || 'USD').trim().toUpperCase();
    const cleanProformaNumber = dto.proformaNumber.trim().toUpperCase();
    const cleanOriginPort = dto.originPort?.trim() || null;

    await this.ensureActiveIncoterm(incotermCode);
    await this.ensureActiveCurrency(currencyCode);
    if (cleanOriginPort) {
      await this.ensureActiveOriginPort(cleanOriginPort);
    }

    const existingProforma = await this.prisma.importProforma.findFirst({
      where: {
        quotation_id: quotationId,
        proforma_number: cleanProformaNumber,
        ...(dto.supplierId ? { supplier_id: dto.supplierId } : {}),
      },
    });
    if (existingProforma) {
      throw new ConflictException(
        `Ya existe la proforma "${cleanProformaNumber}" registrada en esta negociación.`,
      );
    }

    const { itemsData, computedFob } = await this.prepareProformaItems(
      companyId,
      quotation,
      dto.items || [],
    );

    const totalFob = dto.totalFob > 0 ? r2(Number(dto.totalFob)) : r2(computedFob);
    const freight = r2(Number(dto.estimatedFreight || 0));
    const insurance = r2(Number(dto.estimatedInsurance || 0));
    const totalCif = r2(totalFob + freight + insurance);

    const proforma = await this.prisma.importProforma.create({
      data: {
        quotation_id: quotationId,
        supplier_id: dto.supplierId || null,
        supplier_name: dto.supplierName.trim(),
        supplier_country: (dto.supplierCountry || 'CN').toUpperCase(),
        proforma_number: cleanProformaNumber,
        incoterm: incotermCode,
        origin_port: cleanOriginPort,
        currency_code: currencyCode,
        total_fob: totalFob,
        estimated_freight: freight,
        estimated_insurance: insurance,
        total_cif: totalCif,
        lead_time_days: dto.leadTimeDays ?? 30,
        payment_terms: dto.paymentTerms?.trim() || null,
        validity_date: dto.validityDate ? new Date(dto.validityDate) : null,
        notes: dto.notes?.trim() || null,
        document_name: dto.documentName?.trim() || null,
        document_mime_type: dto.documentMimeType?.trim() || null,
        document_size_bytes: dto.documentSizeBytes ?? null,
        document_data: dto.documentData || null,
        status: 'EN_EVALUACION',
        items: {
          create: itemsData,
        },
      },
      include: {
        supplier: true,
        items: true,
      },
    });

    return proforma;
  }

  async updateProforma(companyId: string, quotationId: string, proformaId: string, dto: UpdateProformaDto) {
    const quotation = await this.prisma.importQuotation.findFirst({
      where: { id: quotationId, company_id: companyId },
    });
    if (!quotation) throw new NotFoundException('Cotización no encontrada.');
    if (quotation.status === 'ADJUDICADA') {
      throw new BadRequestException('No se pueden editar ofertas de una cotización ya aceptada.');
    }

    const proforma = await this.prisma.importProforma.findFirst({
      where: { id: proformaId, quotation_id: quotationId },
    });
    if (!proforma) throw new NotFoundException('Proforma no encontrada.');
    if (proforma.status === 'GANADORA' || proforma.status === 'DESCARTADA_EN_CARTERA') {
      throw new BadRequestException('Solo se pueden editar ofertas que están en evaluación.');
    }

    const incotermCode = dto.incoterm ? dto.incoterm.trim().toUpperCase() : undefined;
    const currencyCode = dto.currencyCode ? dto.currencyCode.trim().toUpperCase() : undefined;
    const cleanOriginPort = dto.originPort !== undefined ? dto.originPort?.trim() || null : undefined;
    const cleanProformaNumber = dto.proformaNumber ? dto.proformaNumber.trim().toUpperCase() : undefined;

    if (incotermCode) await this.ensureActiveIncoterm(incotermCode);
    if (currencyCode) await this.ensureActiveCurrency(currencyCode);
    if (cleanOriginPort) await this.ensureActiveOriginPort(cleanOriginPort);

    if (cleanProformaNumber) {
      const duplicate = await this.prisma.importProforma.findFirst({
        where: {
          quotation_id: quotationId,
          proforma_number: cleanProformaNumber,
          id: { not: proformaId },
          ...(dto.supplierId ? { supplier_id: dto.supplierId } : {}),
        },
      });
      if (duplicate) {
        throw new ConflictException(
          `Ya existe otra oferta con la proforma "${cleanProformaNumber}" en esta negociación.`,
        );
      }
    }

    let preparedItems: { itemsData: any[]; computedFob: number } | null = null;
    if (dto.items && dto.items.length > 0) {
      preparedItems = await this.prepareProformaItems(companyId, quotation, dto.items);
    }

    const nextFob = preparedItems
      ? dto.totalFob && dto.totalFob > 0
        ? r2(Number(dto.totalFob))
        : r2(preparedItems.computedFob)
      : dto.totalFob !== undefined
        ? r2(Number(dto.totalFob))
        : r2(Number(proforma.total_fob || 0));

    const nextFreight =
      dto.estimatedFreight !== undefined
        ? r2(Number(dto.estimatedFreight))
        : r2(Number(proforma.estimated_freight || 0));
    const nextInsurance =
      dto.estimatedInsurance !== undefined
        ? r2(Number(dto.estimatedInsurance))
        : r2(Number(proforma.estimated_insurance || 0));
    const shouldUpdateTotals =
      preparedItems !== null ||
      dto.totalFob !== undefined ||
      dto.estimatedFreight !== undefined ||
      dto.estimatedInsurance !== undefined;
    const nextCif = r2(nextFob + nextFreight + nextInsurance);

    return this.prisma.importProforma.update({
      where: { id: proformaId },
      data: {
        ...(dto.supplierId !== undefined ? { supplier_id: dto.supplierId || null } : {}),
        ...(dto.supplierName ? { supplier_name: dto.supplierName.trim() } : {}),
        ...(dto.supplierCountry ? { supplier_country: dto.supplierCountry.toUpperCase() } : {}),
        ...(cleanProformaNumber ? { proforma_number: cleanProformaNumber } : {}),
        ...(incotermCode ? { incoterm: incotermCode } : {}),
        ...(cleanOriginPort !== undefined ? { origin_port: cleanOriginPort } : {}),
        ...(currencyCode ? { currency_code: currencyCode } : {}),
        ...(dto.totalFob !== undefined || preparedItems !== null ? { total_fob: nextFob } : {}),
        ...(dto.estimatedFreight !== undefined ? { estimated_freight: nextFreight } : {}),
        ...(dto.estimatedInsurance !== undefined ? { estimated_insurance: nextInsurance } : {}),
        ...(shouldUpdateTotals ? { total_cif: nextCif } : {}),
        ...(dto.leadTimeDays !== undefined ? { lead_time_days: dto.leadTimeDays } : {}),
        ...(dto.paymentTerms !== undefined ? { payment_terms: dto.paymentTerms?.trim() || null } : {}),
        ...(dto.validityDate ? { validity_date: new Date(dto.validityDate) } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        ...(dto.rejectionReason !== undefined ? { rejection_reason: dto.rejectionReason?.trim() || null } : {}),
        ...(dto.documentData
          ? {
              document_name: dto.documentName?.trim() || 'proforma.pdf',
              document_mime_type: dto.documentMimeType?.trim() || 'application/pdf',
              document_size_bytes: dto.documentSizeBytes ?? null,
              document_data: dto.documentData,
            }
          : {}),
        ...(preparedItems
          ? {
              items: {
                deleteMany: {},
                create: preparedItems.itemsData,
              },
            }
          : {}),
      },
      include: {
        supplier: true,
        items: true,
      },
    });
  }

  async getProformaDocument(companyId: string, quotationId: string, proformaId: string) {
    const quotation = await this.prisma.importQuotation.findFirst({
      where: { id: quotationId, company_id: companyId },
      select: { id: true },
    });
    if (!quotation) throw new NotFoundException('Cotización no encontrada.');

    const proforma = await this.prisma.importProforma.findFirst({
      where: { id: proformaId, quotation_id: quotationId },
      select: {
        id: true,
        document_name: true,
        document_mime_type: true,
        document_data: true,
      },
    });
    if (!proforma || !proforma.document_data) {
      throw new NotFoundException('Esta oferta no tiene un documento de cotización adjunto.');
    }

    const raw = proforma.document_data;
    const base64 = raw.includes(';base64,') ? raw.split(';base64,')[1] : raw;
    return {
      fileName: proforma.document_name || 'proforma.pdf',
      mimeType: proforma.document_mime_type || 'application/pdf',
      buffer: Buffer.from(base64, 'base64'),
    };
  }

  async deleteProforma(companyId: string, quotationId: string, proformaId: string) {
    const quotation = await this.prisma.importQuotation.findFirst({
      where: { id: quotationId, company_id: companyId },
    });
    if (!quotation) throw new NotFoundException('Cotización no encontrada.');
    if (quotation.status === 'ADJUDICADA') {
      throw new BadRequestException('No se puede eliminar una proforma de una cotización adjudicada.');
    }

    await this.prisma.importProforma.delete({ where: { id: proformaId } });
    return { success: true };
  }

  /**
   * Aceptar la oferta ganadora de la negociación.
   * Marca la oferta aceptada como GANADORA, pasa el resto a DESCARTADA_EN_CARTERA
   * y deja la cotización lista en Apartado 2 para formalizar el Pedido al Exterior.
   */
  async awardProforma(companyId: string, quotationId: string, proformaId: string, reason: string) {
    const cleanReason = (reason || '').trim();
    if (!cleanReason) {
      throw new BadRequestException('Debes escribir el motivo de elección antes de aceptar la oferta.');
    }
    if (cleanReason.length > 250) {
      throw new BadRequestException('El motivo de elección no puede superar los 250 caracteres.');
    }

    const quotation = await this.prisma.importQuotation.findFirst({
      where: { id: quotationId, company_id: companyId },
      include: { proformas: { include: { items: true, supplier: true } } },
    });
    if (!quotation) throw new NotFoundException('Cotización no encontrada.');
    if (quotation.status === 'ADJUDICADA') {
      throw new ConflictException('Esta cotización ya fue adjudicada previamente.');
    }

    const winner = quotation.proformas.find((p) => p.id === proformaId);
    if (!winner) {
      throw new NotFoundException(`La proforma "${proformaId}" no pertenece a esta cotización.`);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Marcar la ganadora
      await tx.importProforma.update({
        where: { id: proformaId },
        data: { status: 'GANADORA' },
      });

      // 2. Marcar las no ganadoras como "DESCARTADA_EN_CARTERA"
      const nonWinners = quotation.proformas.filter((p) => p.id !== proformaId);
      for (const nw of nonWinners) {
        await tx.importProforma.update({
          where: { id: nw.id },
          data: {
            status: 'DESCARTADA_EN_CARTERA',
            rejection_reason: nw.rejection_reason || 'Opción alternativa descartada en comparativo final.',
          },
        });
      }

      // 3. Actualizar la cotización a ADJUDICADA guardando el motivo de elección (pendiente de formalizar Pedido)
      await tx.importQuotation.update({
        where: { id: quotationId },
        data: {
          status: 'ADJUDICADA',
          awarded_proforma_id: proformaId,
          award_reason: cleanReason,
        },
      });

      return {
        quotationId,
        awardedProformaId: proformaId,
        awardReason: cleanReason,
        pendingOrderRegistration: true,
        generatedOrder: null,
      };
    });
  }

  private async ensureActiveIncoterm(code: string): Promise<void> {
    const delegate = (this.prisma as any).incoterm;
    if (!delegate?.findUnique || !delegate?.count) return;
    const totalCount = await delegate.count();
    if (totalCount === 0) return;

    const record = await delegate.findUnique({ where: { code } });
    if (!record || record.is_active === false) {
      throw new BadRequestException(
        `El Incoterm "${code}" no existe o está inactivo en el maestro de Configuración Aduanera.`,
      );
    }
  }

  private async ensureActiveCurrency(code: string): Promise<void> {
    const delegate = (this.prisma as any).currency;
    if (!delegate?.findUnique || !delegate?.count) return;
    const totalCount = await delegate.count();
    if (totalCount === 0) return;

    const record = await delegate.findUnique({ where: { code } });
    if (!record || record.is_active === false) {
      throw new BadRequestException(
        `La moneda "${code}" no existe o está inactiva en el maestro de Configuración Aduanera.`,
      );
    }
  }

  private async ensureActiveOriginPort(portNameOrCode: string): Promise<void> {
    const delegate = (this.prisma as any).port;
    if (!delegate?.findFirst || !delegate?.count) return;
    const activeStatuses = ['ACTIVE', 'ACTIVO'];
    const originTypes = ['ORIGIN', 'ORIGEN', 'BOTH', 'AMBOS'];
    const activeOriginCount = await delegate.count({
      where: {
        status: { in: activeStatuses },
        type: { in: originTypes },
      },
    });
    if (activeOriginCount === 0) return;

    const match = await delegate.findFirst({
      where: {
        status: { in: activeStatuses },
        type: { in: originTypes },
        OR: [
          { name: { equals: portNameOrCode, mode: 'insensitive' } },
          { code: { equals: portNameOrCode.toUpperCase() } },
        ],
      },
    });
    if (!match) {
      throw new BadRequestException(
        `El puerto de origen "${portNameOrCode}" no existe o no está activo en el maestro de Puertos.`,
      );
    }
  }

  private normalizeHsCode(raw?: string | null): string | undefined {
    const clean = (raw || '').replace(/[.\-\s]/g, '').trim();
    return clean ? clean : undefined;
  }

  private async enrichItemsWithInventoryHsCode(companyId: string, items: any[]): Promise<any[]> {
    const normalized = items.map((it) => {
      const hs = this.normalizeHsCode(it.hsCode);
      return hs ? { ...it, hsCode: hs } : it;
    });

    const delegate = (this.prisma as any).inventoryProduct;
    if (!delegate?.findMany) return normalized;

    const missing = normalized.filter((it) => !it.hsCode && (it.productId || it.sku));
    if (missing.length === 0) return normalized;

    const productIds = Array.from(new Set(missing.map((it) => it.productId).filter(Boolean)));
    const skus = Array.from(
      new Set(missing.map((it) => (it.sku ? String(it.sku).trim().toUpperCase() : '')).filter(Boolean)),
    );
    if (productIds.length === 0 && skus.length === 0) return normalized;

    const orFilters: any[] = [];
    if (productIds.length > 0) orFilters.push({ id: { in: productIds } });
    if (skus.length > 0) orFilters.push({ sku: { in: skus } });

    const products = await delegate.findMany({
      where: {
        company_id: companyId,
        hs_code: { not: null },
        OR: orFilters,
      },
      select: { id: true, sku: true, hs_code: true },
    });

    const byId = new Map<string, string>();
    const bySku = new Map<string, string>();
    for (const prod of products || []) {
      const hs = this.normalizeHsCode(prod.hs_code);
      if (!hs) continue;
      if (prod.id) byId.set(prod.id, hs);
      if (prod.sku) bySku.set(String(prod.sku).toUpperCase(), hs);
    }

    return normalized.map((it) => {
      if (it.hsCode) return it;
      const resolved =
        (it.productId ? byId.get(it.productId) : undefined) ||
        (it.sku ? bySku.get(String(it.sku).trim().toUpperCase()) : undefined);
      return resolved ? { ...it, hsCode: resolved } : it;
    });
  }

  private async enrichQuotationsWithHsCode(companyId: string, quotations: any[]): Promise<any[]> {
    if (!quotations || quotations.length === 0) return quotations;

    const flatRefs: Array<{ productId?: string; sku?: string; hsCode?: string }> = [];
    for (const q of quotations) {
      for (const qi of Array.isArray(q.items) ? q.items : []) {
        flatRefs.push({
          productId: qi.productId,
          sku: qi.sku,
          hsCode: qi.hsCode,
        });
      }
      for (const p of q.proformas || []) {
        for (const pi of p.items || []) {
          flatRefs.push({
            productId: pi.product_id,
            sku: pi.sku,
            hsCode: pi.hs_code,
          });
        }
      }
    }

    const enrichedRefs = await this.enrichItemsWithInventoryHsCode(companyId, flatRefs);
    const resolvedByProductId = new Map<string, string>();
    const resolvedBySku = new Map<string, string>();
    for (const item of enrichedRefs) {
      const hs = this.normalizeHsCode(item.hsCode);
      if (!hs) continue;
      if (item.productId) resolvedByProductId.set(item.productId, hs);
      if (item.sku) resolvedBySku.set(String(item.sku).trim().toUpperCase(), hs);
    }

    const pickHs = (productId?: string | null, sku?: string | null, current?: string | null) => {
      const normalized = this.normalizeHsCode(current);
      if (normalized) return normalized;
      if (productId && resolvedByProductId.has(productId)) return resolvedByProductId.get(productId);
      if (sku && resolvedBySku.has(String(sku).trim().toUpperCase())) {
        return resolvedBySku.get(String(sku).trim().toUpperCase());
      }
      return undefined;
    };

    return quotations.map((q) => {
      const enrichedQItems = (Array.isArray(q.items) ? q.items : []).map((qi: any) => {
        const hs = pickHs(qi.productId, qi.sku, qi.hsCode);
        return hs ? { ...qi, hsCode: hs } : qi;
      });
      const enrichedProformas = (q.proformas || []).map((p: any) => ({
        ...p,
        items: (p.items || []).map((pi: any) => {
          const matchedQuoteItem = enrichedQItems.find(
            (qi: any) =>
              (pi.product_id && qi.productId === pi.product_id) ||
              (pi.sku && qi.sku && String(qi.sku).toUpperCase() === String(pi.sku).toUpperCase()),
          );
          const hs = pickHs(pi.product_id, pi.sku, pi.hs_code || matchedQuoteItem?.hsCode);
          return hs ? { ...pi, hs_code: hs } : pi;
        }),
      }));
      return {
        ...q,
        items: enrichedQItems,
        proformas: enrichedProformas,
      };
    });
  }

  private async prepareProformaItems(companyId: string, quotation: any, rawItems: any[]) {
    const quotationItems = Array.isArray(quotation?.items) ? (quotation.items as any[]) : [];
    const itemsWithQuotationHs = rawItems.map((it) => {
      if (it.hsCode?.trim()) return it;
      const match = quotationItems.find(
        (qi) =>
          (it.productId && qi.productId === it.productId) ||
          (it.sku && qi.sku && String(qi.sku).toUpperCase() === it.sku.trim().toUpperCase()),
      );
      return match?.hsCode ? { ...it, hsCode: match.hsCode } : it;
    });
    const enrichedProformaItems = await this.enrichItemsWithInventoryHsCode(
      companyId,
      itemsWithQuotationHs,
    );

    let computedFob = 0;
    const itemsData = enrichedProformaItems.map((it) => {
      const q = r4(Number(it.quantity || 0));
      const p = r4(Number(it.unitPrice || 0));
      const itemFob = r2(q * p);
      computedFob += itemFob;
      return {
        product_id: it.productId || null,
        sku: it.sku?.trim().toUpperCase() || null,
        description: it.description.trim(),
        quantity: q,
        unit_price: p,
        total_fob: itemFob,
        unit_code: it.unitCode || 'NIU',
        hs_code: it.hsCode || null,
      };
    });

    return { itemsData, computedFob };
  }

  private mapQuotation(q: any) {
    return {
      id: q.id,
      companyId: q.company_id,
      quotationNumber: q.quotation_number,
      title: q.title,
      targetIncoterm: q.target_incoterm,
      targetCurrency: q.target_currency,
      status: q.status,
      awardedProformaId: q.awarded_proforma_id,
      awardReason: q.award_reason || null,
      notes: q.notes,
      items: (q.items as any[]) || [],
      createdAt: q.created_at,
      updatedAt: q.updated_at,
      proformasCount: q.proformas?.length ?? 0,
      order: q.order ? { id: q.order.id, orderNumber: q.order.order_number, status: q.order.status } : null,
      proformas: (q.proformas || []).map((p: any) => ({
        id: p.id,
        supplierId: p.supplier_id,
        supplierName: p.supplier_name,
        supplierCountry: p.supplier_country,
        supplierContact: p.supplier?.contact_name || null,
        supplierEmail: p.supplier?.email || null,
        supplierPhone: p.supplier?.phone || null,
        proformaNumber: p.proforma_number,
        incoterm: p.incoterm,
        originPort: p.origin_port,
        currencyCode: p.currency_code,
        totalFob: Number(p.total_fob),
        estimatedFreight: Number(p.estimated_freight || 0),
        estimatedInsurance: Number(p.estimated_insurance || 0),
        totalCif: Number(p.total_cif || 0),
        leadTimeDays: p.lead_time_days,
        paymentTerms: p.payment_terms,
        validityDate: p.validity_date,
        status: p.status,
        rejectionReason: p.rejection_reason,
        notes: p.notes,
        hasDocument: Boolean(p.document_name),
        documentName: p.document_name || null,
        documentMimeType: p.document_mime_type || null,
        documentSizeBytes: p.document_size_bytes ?? null,
        createdAt: p.created_at,
        items: (p.items || []).map((it: any) => ({
          id: it.id,
          productId: it.product_id,
          sku: it.sku,
          description: it.description,
          quantity: Number(it.quantity),
          unitPrice: Number(it.unit_price),
          totalFob: Number(it.total_fob),
          unitCode: it.unit_code,
          hsCode: it.hs_code,
        })),
      })),
    };
  }
}
