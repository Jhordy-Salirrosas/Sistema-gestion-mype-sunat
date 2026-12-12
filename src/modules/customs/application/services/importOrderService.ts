import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../../../database/prismaService';
import {
  CreateImportOrderDto,
  AdvanceStageDto,
  AddOrderDocumentDto,
  GenerateShipmentFromOrderDto,
  STAGE_CHECKLIST,
} from '../dto/importOrderDto';

const STAGE_NAMES = [
  'Solicitud',
  'Aprobación / OC',
  'Proforma',
  'Embarque',
  'Tránsito',
  'Arribo',
  'Almacén Aduanero',
  'DAM',
  'Canal',
  'Tributos',
  'Levante',
  'Retiro',
  'Recepción',
  'Costeo',
];

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

@Injectable()
export class ImportOrderService {
  constructor(private readonly prisma: PrismaService) {}

  async listOrders(companyId: string, query?: { status?: string; search?: string }) {
    const where: any = { company_id: companyId };

    if (query?.status) {
      where.status = query.status;
    }

    if (query?.search) {
      where.OR = [
        { order_number: { contains: query.search, mode: 'insensitive' } },
        { supplier_name: { contains: query.search, mode: 'insensitive' } },
        { proforma_number: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const orders = await this.prisma.importOrder.findMany({
      where,
      include: {
        items: true,
        stages: {
          orderBy: { stage_index: 'asc' },
        },
        documents: {
          orderBy: { stage_index: 'asc' },
        },
        shipment: {
          select: { id: true, shipment_number: true, status: true },
        },
        declarations: {
          select: { id: true, dua_number: true, channel: true, status: true },
        },
        goods_receipts: {
          select: { id: true, receipt_number: true, status: true },
        },
      },
      orderBy: { issue_date: 'desc' },
      take: 100,
    });

    return {
      total: orders.length,
      items: orders.map((o) => this.mapOrderResponse(o)),
    };
  }

  async getOrderById(companyId: string, id: string) {
    const order = await this.prisma.importOrder.findFirst({
      where: { id, company_id: companyId },
      include: {
        items: true,
        stages: {
          orderBy: { stage_index: 'asc' },
        },
        documents: {
          orderBy: { stage_index: 'asc' },
        },
        supplier: true,
        shipment: {
          include: {
            customs_broker: true,
            declarations: true,
          },
        },
        declarations: true,
        goods_receipts: {
          include: {
            items: true,
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException(`Orden de importación con ID "${id}" no encontrada.`);
    }

    if (order.status === 'PENDIENTE_COMPRA') {
      throw new BadRequestException(
        'Este pedido está pendiente de revisión y compra en el Módulo de Compras. Debe confirmarse en Compras antes de iniciar la trazabilidad aduanera.',
      );
    }
    if (order.status === 'CANCELADA') {
      throw new BadRequestException('No se puede avanzar un pedido al exterior anulado.');
    }

    return this.mapOrderResponse(order);
  }

  async createOrder(companyId: string, dto: CreateImportOrderDto) {
    const now = new Date();
    const issueDate = dto.issueDate ? new Date(dto.issueDate) : now;
    const year = issueDate.getFullYear();

    // Generar correlativo de orden de importación si no se proporciona
    let orderNumber = (dto.orderNumber ?? '').trim().toUpperCase();
    if (!orderNumber) {
      const count = await this.prisma.importOrder.count({ where: { company_id: companyId } });
      orderNumber = `OC-${year}-${String(count + 1).padStart(4, '0')}`;
    }

    const existing = await this.prisma.importOrder.findFirst({
      where: { company_id: companyId, order_number: orderNumber },
    });
    if (existing) {
      throw new ConflictException(`Ya existe la orden de importación "${orderNumber}".`);
    }

    const supplierCountry = (dto.supplierCountry ?? 'CN').trim().toUpperCase();
    if (supplierCountry === 'PE') {
      throw new BadRequestException(
        'El país de origen del proveedor del exterior debe ser distinto a Perú (PE).',
      );
    }

    const incotermCode = (dto.incoterm ?? 'FOB').trim().toUpperCase();
    const currencyCode = (dto.currencyCode ?? 'USD').trim().toUpperCase();
    const transportMode = (dto.transportMode ?? 'MARITIMO').trim().toUpperCase();
    const portOrigin = dto.portOfOrigin?.trim() || undefined;
    const portDest = dto.portOfDestination?.trim() || 'CALLAO';

    await this.ensureActiveIncoterm(incotermCode);
    await this.ensureActiveCurrency(currencyCode);
    if (portOrigin) {
      await this.ensureActivePort(portOrigin, 'ORIGIN');
    }
    if (portDest) {
      await this.ensureActivePort(portDest, 'DESTINATION');
    }
    if (portOrigin && portDest && portOrigin.toUpperCase() === portDest.toUpperCase()) {
      throw new BadRequestException('El puerto de origen y el puerto de destino no pueden ser iguales.');
    }
    this.validateTransportPortCoherence(transportMode, portOrigin, portDest);

    let linkedQuotation: any = null;
    let winningProforma: any = null;
    if (dto.quotationId) {
      const quotationDelegate = (this.prisma as any).importQuotation;
      if (quotationDelegate?.findFirst) {
        linkedQuotation = await quotationDelegate.findFirst({
          where: { id: dto.quotationId, company_id: companyId },
          include: {
            order: { select: { id: true, order_number: true } },
            proformas: { include: { items: true } },
          },
        });
        if (!linkedQuotation) {
          throw new NotFoundException(`Cotización "${dto.quotationId}" no encontrada.`);
        }
        if (linkedQuotation.status !== 'ADJUDICADA') {
          throw new BadRequestException(
            'Solo se puede registrar un pedido desde una cotización cuya oferta ya fue aceptada.',
          );
        }
        if (linkedQuotation.order) {
          throw new ConflictException(
            `Esta cotización ya tiene un pedido registrado (${linkedQuotation.order.order_number}).`,
          );
        }
        winningProforma =
          (linkedQuotation.proformas || []).find(
            (p: any) => p.status === 'GANADORA' || p.id === linkedQuotation.awarded_proforma_id,
          ) || null;
      }
    }

    // Si proviene de una oferta aceptada en Apartado 1, bloquear modificación o añadido de ítems
    let totalFob = 0;
    let itemsData: Array<{
      product_code: string | undefined;
      description: string;
      hs_code: string | undefined;
      quantity: number;
      unit_price_fob: number;
      total_fob: number;
      unit_code: string;
    }>;

    if (winningProforma?.items && winningProforma.items.length > 0) {
      if (dto.items.length !== winningProforma.items.length) {
        throw new BadRequestException(
          'Los productos del pedido deben coincidir exactamente con la oferta aceptada en Cotizaciones.',
        );
      }
      itemsData = winningProforma.items.map((winIt: any, idx: number) => {
        const q = Number(winIt.quantity);
        const p = r4(Number(winIt.unit_price));
        const lineFob = r2(q * p);
        totalFob += lineFob;
        const incomingHs = dto.items[idx]?.hsCode?.replace(/[.\-\s]/g, '').trim();
        const existingHs = winIt.hs_code ? String(winIt.hs_code).replace(/[.\-\s]/g, '').trim() : undefined;
        return {
          product_code: winIt.sku?.trim().toUpperCase() || dto.items[idx]?.productCode?.trim().toUpperCase(),
          description: String(winIt.description).trim(),
          hs_code: existingHs || incomingHs || undefined,
          quantity: q,
          unit_price_fob: p,
          total_fob: lineFob,
          unit_code: winIt.unit_code ?? 'NIU',
        };
      });
    } else {
      itemsData = dto.items.map((it) => {
        const lineFob = r2(it.quantity * it.unitPriceFob);
        totalFob += lineFob;
        return {
          product_code: it.productCode?.trim().toUpperCase(),
          description: it.description.trim(),
          hs_code: it.hsCode?.trim(),
          quantity: it.quantity,
          unit_price_fob: r4(it.unitPriceFob),
          total_fob: lineFob,
          unit_code: it.unitCode ?? 'NIU',
        };
      });
    }

    const freight = r2(dto.estimatedFreight ?? 0);
    const insurance = r2(dto.estimatedInsurance ?? 0);
    const totalCif = r2(totalFob + freight + insurance);

    const candidateSupplierId = dto.supplierId || winningProforma?.supplier_id || undefined;
    const resolvedSupplierId = await this.resolveForeignSupplierId(companyId, candidateSupplierId);

    const initialStageIndex = 0; // Solicitud -> enviada al Módulo de Compras
    const initialStageName = STAGE_NAMES[initialStageIndex];

    const order = await this.prisma.importOrder.create({
      data: {
        company_id: companyId,
        order_number: orderNumber,
        supplier_name: dto.supplierName.trim(),
        supplier_country: supplierCountry,
        supplier_tax_id: dto.supplierTaxId?.trim().toUpperCase() || undefined,
        supplier_address: dto.supplierAddress?.trim() || undefined,
        supplier_condition: dto.supplierCondition?.trim() || 'FABRICANTE',
        is_related: Boolean(dto.isRelated),
        supplier_email: dto.supplierEmail?.trim() || undefined,
        supplier_phone: dto.supplierPhone?.trim() || undefined,
        supplier_id: resolvedSupplierId,
        quotation_id: linkedQuotation?.id ?? (dto.quotationId || undefined),
        incoterm: incotermCode,
        currency_code: currencyCode,
        issue_date: issueDate,
        expected_arrival_date: dto.expectedArrivalDate ? new Date(dto.expectedArrivalDate) : undefined,
        port_of_origin: portOrigin,
        port_of_destination: portDest,
        transport_mode: transportMode,
        total_fob: r2(totalFob),
        estimated_freight: freight,
        estimated_insurance: insurance,
        total_cif: totalCif,
        current_stage: initialStageName,
        current_stage_index: initialStageIndex,
        status: 'PENDIENTE_COMPRA',
        proforma_number: dto.proformaNumber?.trim(),
        notes: dto.notes,
        responsible: dto.responsible,
        items: {
          create: itemsData,
        },
        stages: {
          create: [
            {
              stage_index: 0,
              stage_name: initialStageName,
              status: 'COMPLETADO',
              user_name: dto.responsible ?? 'Operador Comercio Exterior',
              evidence_notes: `Pedido registrado y enviado al Módulo de Compras para compra a ${dto.supplierName.trim()}.`,
            },
          ],
        },
      },
      include: {
        items: true,
        stages: true,
        documents: true,
      },
    });

    if (winningProforma?.document_name && (!dto.documentUrl || dto.documentUrl.startsWith('/customs/quotations/'))) {
      await this.prisma.importOrderDocument.create({
        data: {
          order_id: order.id,
          stage_index: 2,
          stage_name: STAGE_NAMES[2] || 'Proforma',
          document_type: 'PROFORMA',
          document_number: dto.proformaNumber || winningProforma.proforma_number || orderNumber,
          storage_url:
            dto.documentUrl ||
            `/customs/quotations/${linkedQuotation.id}/proformas/${winningProforma.id}/document`,
          file_name: dto.documentFileName || winningProforma.document_name,
          mime_type: winningProforma.document_mime_type || 'application/pdf',
          file_size_bytes: winningProforma.document_size_bytes ?? null,
          is_verified: true,
          file_hash: crypto
            .createHash('sha256')
            .update(`${order.id}-${winningProforma.id}-${Date.now()}`)
            .digest('hex'),
          uploaded_by: dto.responsible ?? 'Operador Comercio Exterior',
        },
      });
    } else if (dto.documentUrl) {
      const docName = dto.documentFileName || `Proforma_${dto.proformaNumber || orderNumber}.pdf`;
      await this.prisma.importOrderDocument.create({
        data: {
          order_id: order.id,
          stage_index: 1,
          stage_name: initialStageName,
          document_type: 'PROFORMA',
          document_number: dto.proformaNumber || orderNumber,
          storage_url: dto.documentUrl,
          file_name: docName,
          file_hash: crypto.createHash('sha256').update(`${order.id}-${dto.documentUrl}-${Date.now()}`).digest('hex'),
          uploaded_by: dto.responsible ?? 'Operador Comercio Exterior',
        },
      });
    }

    return this.mapOrderResponse(order);
  }

  async addDocument(companyId: string, orderId: string, dto: AddOrderDocumentDto) {
    const order = await this.prisma.importOrder.findFirst({
      where: { id: orderId, company_id: companyId },
      include: {
        declarations: { select: { id: true } },
      },
    });

    if (!order) {
      throw new NotFoundException(`Orden de importación con ID "${orderId}" no encontrada.`);
    }

    if (order.status === 'PENDIENTE_COMPRA') {
      throw new BadRequestException(
        'Este pedido está pendiente de confirmación en el Módulo de Compras. Confirma la compra antes de adjuntar documentos de trazabilidad.',
      );
    }
    if (order.status === 'CANCELADA') {
      throw new BadRequestException('No se pueden adjuntar documentos a un pedido al exterior anulado.');
    }

    const stageReq = STAGE_CHECKLIST.find((s) => s.stageIndex === dto.stageIndex);
    if (!stageReq) {
      throw new BadRequestException(`Índice de etapa inválido (${dto.stageIndex}).`);
    }

    if (typeof order.current_stage_index === 'number') {
      const hasDeclaration =
        Array.isArray((order as any).declarations) && (order as any).declarations.length > 0;
      const maxAllowedStage = order.shipment_id
        ? hasDeclaration
          ? Math.min(13, Math.max(3, order.current_stage_index + 1))
          : Math.min(6, Math.max(3, order.current_stage_index + 1))
        : Math.min(2, order.current_stage_index + 1);

      if (dto.stageIndex > maxAllowedStage) {
        if (!order.shipment_id && dto.stageIndex > 2) {
          throw new BadRequestException(
            'En Pedidos y Órdenes solo se adjuntan documentos hasta la Etapa 2 (Proforma). Genera el Expediente de Tránsito (Paso 3) para habilitar Embarque y las etapas siguientes.',
          );
        }
        if (order.shipment_id && !hasDeclaration && dto.stageIndex >= 7) {
          throw new BadRequestException(
            'Las etapas de DAM, Canal, Tributos y Levante se habilitan después de numerar la DAM en el Apartado 4 (Despacho Aduanero).',
          );
        }
        throw new BadRequestException(
          `Validación secuencial: la orden se encuentra en la etapa ${order.current_stage_index} (${order.current_stage}). Completa las etapas previas antes de adjuntar documentos en la etapa ${dto.stageIndex} (${stageReq.stageName}).`,
        );
      }
    }

    const docType = dto.documentType.trim().toUpperCase();
    if (!stageReq.allowedDocTypes.includes(docType)) {
      throw new BadRequestException(
        `El tipo de documento "${docType}" no corresponde a la etapa "${stageReq.stageName}". Permitidos: ${stageReq.allowedDocTypes.join(', ')}.`,
      );
    }

    const fileHash =
      dto.fileHash ||
      crypto.createHash('sha256').update(`${orderId}-${dto.fileName}-${Date.now()}`).digest('hex');

    const document = await this.prisma.importOrderDocument.create({
      data: {
        order_id: order.id,
        stage_index: stageReq.stageIndex,
        stage_name: stageReq.stageName,
        document_type: docType,
        document_number: dto.documentNumber.trim(),
        file_name: dto.fileName.trim(),
        storage_url: dto.storageUrl.trim(),
        file_hash: fileHash,
        file_size_bytes: dto.fileSizeBytes ?? 1024,
        mime_type: dto.mimeType ?? 'application/pdf',
        is_mandatory: dto.isMandatory ?? true,
        is_verified: true,
        uploaded_by: dto.uploadedBy ?? 'Operador Comercio Exterior',
      },
    });

    // Si la orden ya tiene un expediente aduanero vinculado, replicar en customs_documents
    if (order.shipment_id) {
      await this.prisma.customsDocument.create({
        data: {
          shipment_id: order.shipment_id,
          document_type: dto.documentType.slice(0, 3).toUpperCase(),
          document_number: dto.documentNumber,
          issue_date: new Date(),
          issuer_name: dto.uploadedBy ?? order.supplier_name,
          storage_url: dto.storageUrl,
          is_validated: true,
        },
      });

      await this.prisma.customsEvent.create({
        data: {
          shipment_id: order.shipment_id,
          event_type: 'DOCUMENTO_ADJUNTO',
          event_timestamp: new Date(),
          registered_by: dto.uploadedBy ?? 'USUARIO',
          reference_code: dto.documentNumber,
          event_value: `Checklist [${dto.stageName}]: ${dto.documentType} - ${dto.fileName}`,
        },
      });
    }

    return {
      id: document.id,
      orderId: document.order_id,
      stageIndex: document.stage_index,
      stageName: document.stage_name,
      documentType: document.document_type,
      documentNumber: document.document_number,
      fileName: document.file_name,
      storageUrl: document.storage_url,
      fileHash: document.file_hash,
      fileSizeBytes: document.file_size_bytes,
      mimeType: document.mime_type,
      isMandatory: document.is_mandatory,
      isVerified: document.is_verified,
      uploadedBy: document.uploaded_by,
      createdAt: document.created_at,
    };
  }

  async listDocuments(companyId: string, orderId: string) {
    const order = await this.prisma.importOrder.findFirst({
      where: { id: orderId, company_id: companyId },
      include: {
        documents: {
          orderBy: { stage_index: 'asc' },
        },
      },
    });

    if (!order) {
      throw new NotFoundException(`Orden de importación con ID "${orderId}" no encontrada.`);
    }

    if (order.status === 'PENDIENTE_COMPRA') {
      throw new BadRequestException(
        'Este pedido aún está pendiente de confirmación en el Módulo de Compras. Confirma la compra antes de generar el expediente aduanero.',
      );
    }
    if (order.status === 'CANCELADA') {
      throw new BadRequestException('No se puede generar un expediente aduanero para un pedido anulado.');
    }

    return order.documents.map((d) => ({
      id: d.id,
      orderId: d.order_id,
      stageIndex: d.stage_index,
      stageName: d.stage_name,
      documentType: d.document_type,
      documentNumber: d.document_number,
      fileName: d.file_name,
      storageUrl: d.storage_url,
      fileHash: d.file_hash,
      fileSizeBytes: d.file_size_bytes,
      mimeType: d.mime_type,
      isMandatory: d.is_mandatory,
      isVerified: d.is_verified,
      uploadedBy: d.uploaded_by,
      createdAt: d.created_at,
    }));
  }

  async getChecklist(companyId: string, orderId: string) {
    const order = await this.prisma.importOrder.findFirst({
      where: { id: orderId, company_id: companyId },
      include: {
        documents: true,
      },
    });

    if (!order) {
      throw new NotFoundException(`Orden de importación con ID "${orderId}" no encontrada.`);
    }

    if (order.status === 'PENDIENTE_COMPRA') {
      throw new BadRequestException(
        'Este pedido aún está pendiente de confirmación en el Módulo de Compras. Confirma la compra antes de generar el expediente aduanero.',
      );
    }
    if (order.status === 'CANCELADA') {
      throw new BadRequestException('No se puede generar un expediente aduanero para un pedido anulado.');
    }

    return STAGE_CHECKLIST.map((req) => {
      const attached = order.documents.filter((d) => d.stage_index === req.stageIndex);
      const isCompleted = attached.length > 0;
      return {
        stageIndex: req.stageIndex,
        stageName: req.stageName,
        mandatoryDocType: req.mandatoryDocType,
        mandatoryDocLabel: req.mandatoryDocLabel,
        description: req.description,
        isCompleted,
        isCurrent: order.current_stage_index === req.stageIndex,
        documents: attached.map((d) => ({
          id: d.id,
          documentType: d.document_type,
          documentNumber: d.document_number,
          fileName: d.file_name,
          storageUrl: d.storage_url,
          fileHash: d.file_hash,
          isVerified: d.is_verified,
          createdAt: d.created_at,
        })),
      };
    });
  }

  async advanceStage(companyId: string, id: string, dto: AdvanceStageDto) {
    const order = await this.prisma.importOrder.findFirst({
      where: { id, company_id: companyId },
      include: {
        documents: true,
      },
    });

    if (!order) {
      throw new NotFoundException(`Orden de importación con ID "${id}" no encontrada.`);
    }

    if (order.status === 'PENDIENTE_COMPRA') {
      throw new BadRequestException(
        'Este pedido está pendiente de revisión y compra en el Módulo de Compras. Debe confirmarse en Compras antes de iniciar la trazabilidad aduanera.',
      );
    }
    if (order.status === 'CANCELADA') {
      throw new BadRequestException('No se puede avanzar un pedido al exterior anulado.');
    }

    if (dto.nextStageIndex < 0 || dto.nextStageIndex >= STAGE_NAMES.length) {
      throw new BadRequestException(`Índice de etapa inválido (${dto.nextStageIndex}).`);
    }

    const stageName = STAGE_NAMES[dto.nextStageIndex] || dto.stageName;

    // Validación de documentos de checklist por etapa:
    // Si se pasa a una etapa superior, verificar si la etapa que se deja tiene documento obligatorio
    // O si se adjunta documento en esta misma llamada
    if (dto.documentUrl) {
      const docType = dto.documentType || (STAGE_CHECKLIST[order.current_stage_index]?.mandatoryDocType ?? 'DOCUMENTO');
      const docNum = dto.documentNumber || `DOC-${order.order_number}-${dto.nextStageIndex}`;
      const fName = dto.fileName || `${stageName.replace(/\s+/g, '_')}_document.pdf`;
      const hash =
        dto.fileHash ||
        crypto.createHash('sha256').update(`${order.id}-${fName}-${Date.now()}`).digest('hex');

      await this.prisma.importOrderDocument.create({
        data: {
          order_id: order.id,
          stage_index: order.current_stage_index,
          stage_name: order.current_stage,
          document_type: docType,
          document_number: docNum,
          file_name: fName,
          storage_url: dto.documentUrl,
          file_hash: hash,
          file_size_bytes: 2048,
          mime_type: 'application/pdf',
          is_mandatory: true,
          is_verified: true,
          uploaded_by: dto.userName,
        },
      });
    }

    // Actualizar estado general según la etapa alcanzada
    let nextStatus: any = order.status;
    if (dto.nextStageIndex >= 3 && dto.nextStageIndex <= 4) {
      nextStatus = 'EN_TRANSITO';
    } else if (dto.nextStageIndex === 5) {
      nextStatus = 'ARRIBADA';
    } else if (dto.nextStageIndex >= 6 && dto.nextStageIndex <= 9) {
      nextStatus = 'EN_DESPACHO';
    } else if (dto.nextStageIndex >= 10 && dto.nextStageIndex <= 11) {
      nextStatus = 'CON_LEVANTE';
    } else if (dto.nextStageIndex === 12) {
      nextStatus = 'RECEPCIONADA';
    } else if (dto.nextStageIndex === 13) {
      nextStatus = 'COSTEADA';
    }

    // Si se entra en etapa Embarque (3) o superior y aún no hay expediente aduanero,
    // generar automáticamente el expediente aduanero de importación
    let shipmentId = order.shipment_id;
    if (dto.nextStageIndex >= 3 && !shipmentId) {
      const year = new Date().getFullYear();
      const count = await this.prisma.customsShipment.count({ where: { company_id: companyId } });
      const shipmentNumber = `EXP-${year}-${String(count + 1).padStart(4, '0')}`;

      const createdShipment = await this.prisma.customsShipment.create({
        data: {
          company_id: companyId,
          shipment_number: shipmentNumber,
          order_reference: order.order_number,
          supplier_id: order.supplier_id,
          incoterm: order.incoterm,
          currency_code: order.currency_code,
          transport_mode: order.transport_mode,
          origin_country_code: order.supplier_country || 'CN',
          destination_customs: '118',
          eta_date: order.expected_arrival_date,
          status: dto.nextStageIndex >= 10 ? 'CON_LEVANTE' : 'EN_TRANSITO',
        },
      });

      shipmentId = createdShipment.id;

      await this.prisma.customsEvent.create({
        data: {
          shipment_id: createdShipment.id,
          event_type: 'EXPEDIENTE_GENERADO',
          event_timestamp: new Date(),
          registered_by: dto.userName ?? 'Operador Comercio Exterior',
          reference_code: order.order_number,
          event_value: `Generado automáticamente desde la Orden de Importación ${order.order_number}`,
        },
      });
    }

    await this.prisma.importOrderStageHistory.create({
      data: {
        order_id: order.id,
        stage_index: dto.nextStageIndex,
        stage_name: stageName,
        status: 'COMPLETADO',
        user_name: dto.userName ?? 'Operador Comercio Exterior',
        evidence_notes: dto.evidenceNotes,
        document_url: dto.documentUrl,
      },
    });

    const updated = await this.prisma.importOrder.update({
      where: { id: order.id },
      data: {
        current_stage: stageName,
        current_stage_index: dto.nextStageIndex,
        status: nextStatus,
        shipment_id: shipmentId,
      },
      include: {
        items: true,
        stages: {
          orderBy: { stage_index: 'asc' },
        },
        documents: {
          orderBy: { stage_index: 'asc' },
        },
        shipment: true,
      },
    });

    return this.mapOrderResponse(updated);
  }

  async generateShipment(companyId: string, orderId: string, dto?: GenerateShipmentFromOrderDto) {
    const order = await this.prisma.importOrder.findFirst({
      where: { id: orderId, company_id: companyId },
      include: {
        shipment: true,
      },
    });

    if (!order) {
      throw new NotFoundException(`Orden de importación con ID "${orderId}" no encontrada.`);
    }

    if (order.status === 'PENDIENTE_COMPRA') {
      throw new BadRequestException(
        'Este pedido aún está pendiente de confirmación en el Módulo de Compras. Confirma la compra antes de generar el expediente aduanero.',
      );
    }
    if (order.status === 'CANCELADA') {
      throw new BadRequestException('No se puede generar un expediente aduanero para un pedido anulado.');
    }

    if (order.shipment_id && order.shipment) {
      return order.shipment;
    }

    const year = new Date().getFullYear();
    const count = await this.prisma.customsShipment.count({ where: { company_id: companyId } });
    const shipmentNumber = `EXP-${year}-${String(count + 1).padStart(4, '0')}`;

    const shipment = await this.prisma.customsShipment.create({
      data: {
        company_id: companyId,
        shipment_number: shipmentNumber,
        order_reference: order.order_number,
        supplier_id: order.supplier_id,
        customs_broker_id: dto?.customsBrokerId,
        incoterm: order.incoterm,
        currency_code: order.currency_code,
        transport_mode: order.transport_mode,
        origin_country_code: dto?.originCountryCode || order.supplier_country || 'CN',
        destination_customs: dto?.destinationCustoms || '118',
        etd_date: dto?.etdDate ? new Date(dto.etdDate) : undefined,
        eta_date: dto?.etaDate ? new Date(dto.etaDate) : order.expected_arrival_date,
        status: order.current_stage_index >= 10 ? 'CON_LEVANTE' : 'EN_TRANSITO',
      },
    });

    await this.prisma.importOrder.update({
      where: { id: order.id },
      data: { shipment_id: shipment.id },
    });

    await this.prisma.customsEvent.create({
      data: {
        shipment_id: shipment.id,
        event_type: 'EXPEDIENTE_GENERADO',
        event_timestamp: new Date(),
        registered_by: 'USUARIO',
        reference_code: order.order_number,
        event_value: `Expediente generado para Orden ${order.order_number}`,
      },
    });

    return shipment;
  }

  private async resolveForeignSupplierId(
    companyId: string,
    candidateId?: string,
  ): Promise<string | undefined> {
    if (!candidateId) return undefined;
    const fsDelegate = (this.prisma as any).foreignSupplier;
    if (!fsDelegate?.findFirst) return candidateId;

    const existingFs = await fsDelegate.findFirst({
      where: { id: candidateId, company_id: companyId },
      select: { id: true },
    });
    if (existingFs) return existingFs.id;
    return undefined;
  }

  private async ensureActiveIncoterm(code: string): Promise<void> {
    const delegate = (this.prisma as any).incoterm;
    if (!delegate?.findUnique || !delegate?.count) return;
    if ((await delegate.count()) === 0) return;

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
    if ((await delegate.count()) === 0) return;

    const record = await delegate.findUnique({ where: { code } });
    if (!record || record.is_active === false) {
      throw new BadRequestException(
        `La moneda "${code}" no existe o está inactiva en el maestro de Configuración Aduanera.`,
      );
    }
  }

  private async ensureActivePort(
    portNameOrCode: string,
    role: 'ORIGIN' | 'DESTINATION',
  ): Promise<void> {
    const delegate = (this.prisma as any).port;
    if (!delegate?.findFirst || !delegate?.count) return;

    const activeStatuses = ['ACTIVE', 'ACTIVO'];
    const allowedTypes =
      role === 'ORIGIN'
        ? ['ORIGIN', 'ORIGEN', 'BOTH', 'AMBOS']
        : ['DESTINATION', 'DESTINO', 'BOTH', 'AMBOS'];

    const count = await delegate.count({
      where: { status: { in: activeStatuses }, type: { in: allowedTypes } },
    });
    if (count === 0) return;

    const match = await delegate.findFirst({
      where: {
        status: { in: activeStatuses },
        type: { in: allowedTypes },
        OR: [
          { name: { equals: portNameOrCode, mode: 'insensitive' } },
          { code: { equals: portNameOrCode.toUpperCase() } },
        ],
      },
    });
    if (!match) {
      throw new BadRequestException(
        `El puerto de ${role === 'ORIGIN' ? 'origen' : 'destino'} "${portNameOrCode}" no existe o no está activo.`,
      );
    }
  }

  private validateTransportPortCoherence(
    transportMode: string,
    portOrigin?: string,
    portDest?: string,
  ): void {
    const isAirPort = (name?: string) => Boolean(name && /AÉREO|AEREO|AEROPUERTO|PELIM/i.test(name));
    const isSeaPort = (name?: string) => Boolean(name && /MARÍTIMO|MARITIMO|CHANCAY|CALLAO|PAITA|MATARANI|SHANGHAI|NINGBO|BUSAN|HAMBURGO/i.test(name));

    if (transportMode === 'AEREO' && (isSeaPort(portOrigin) || isSeaPort(portDest))) {
      throw new BadRequestException(
        'Incoherencia logística: seleccionaste transporte Aéreo pero indicaste un puerto marítimo.',
      );
    }
    if (transportMode === 'MARITIMO' && (isAirPort(portOrigin) || isAirPort(portDest))) {
      throw new BadRequestException(
        'Incoherencia logística: seleccionaste transporte Marítimo pero indicaste un aeropuerto.',
      );
    }
  }

  private mapOrderResponse(order: any) {
    return {
      id: order.id,
      orderNumber: order.order_number,
      quotationId: order.quotation_id ?? null,
      supplierName: order.supplier_name,
      supplierCountry: order.supplier_country,
      supplierTaxId: order.supplier_tax_id,
      supplierAddress: order.supplier_address,
      supplierCondition: order.supplier_condition || 'FABRICANTE',
      isRelated: Boolean(order.is_related),
      supplierEmail: order.supplier_email,
      supplierPhone: order.supplier_phone,
      supplierId: order.supplier_id,
      incoterm: order.incoterm,
      currencyCode: order.currency_code,
      issueDate: order.issue_date,
      expectedArrivalDate: order.expected_arrival_date,
      portOfOrigin: order.port_of_origin,
      portOfDestination: order.port_of_destination,
      transportMode: order.transport_mode,
      totalFob: Number(order.total_fob),
      estimatedFreight: Number(order.estimated_freight ?? 0),
      estimatedInsurance: Number(order.estimated_insurance ?? 0),
      totalCif: Number(order.total_cif ?? 0),
      currentStage: order.current_stage,
      currentStageIndex: order.current_stage_index,
      status: order.status,
      proformaNumber: order.proforma_number,
      purchaseDocNumber: order.purchase_doc_number ?? null,
      purchaseDocUrl: order.purchase_doc_url ?? null,
      paidAmount: Number(order.paid_amount ?? 0),
      purchaseConfirmedAt: order.purchase_confirmed_at ?? null,
      purchaseConfirmedBy: order.purchase_confirmed_by ?? null,
      notes: order.notes,
      responsible: order.responsible,
      shipment: order.shipment,
      declarations: order.declarations || [],
      goodsReceipts: order.goods_receipts || [],
      items: (order.items || []).map((it: any) => ({
        id: it.id,
        productCode: it.product_code,
        description: it.description,
        hsCode: it.hs_code,
        quantity: Number(it.quantity),
        unitPriceFob: Number(it.unit_price_fob),
        totalFob: Number(it.total_fob),
        unitCode: it.unit_code,
      })),
      stages: (order.stages || []).map((st: any) => ({
        id: st.id,
        stageIndex: st.stage_index,
        stageName: st.stage_name,
        status: st.status,
        transitionDate: st.transition_date,
        userName: st.user_name,
        evidenceNotes: st.evidence_notes,
        documentUrl: st.document_url,
      })),
      documents: (order.documents || []).map((doc: any) => ({
        id: doc.id,
        orderId: doc.order_id,
        stageIndex: doc.stage_index,
        stageName: doc.stage_name,
        documentType: doc.document_type,
        documentNumber: doc.document_number,
        fileName: doc.file_name,
        storageUrl: doc.storage_url,
        fileHash: doc.file_hash,
        fileSizeBytes: doc.file_size_bytes,
        mimeType: doc.mime_type,
        isMandatory: doc.is_mandatory,
        isVerified: doc.is_verified,
        uploadedBy: doc.uploaded_by,
        createdAt: doc.created_at,
      })),
    };
  }
}
