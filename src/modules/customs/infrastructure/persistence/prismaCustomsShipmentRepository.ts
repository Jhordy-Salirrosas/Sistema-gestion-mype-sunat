import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../database/prismaService';
import {
  AddDocumentData,
  AddEventData,
  CreateShipmentData,
  ICustomsShipmentRepositoryPort,
  ShipmentFilterOptions,
} from '../../domain/ports/customsShipmentRepositoryPort';
import { ShipmentStatus } from '../../domain/enums/shipmentStatus.enum';

@Injectable()
export class PrismaCustomsShipmentRepository implements ICustomsShipmentRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async createShipment(data: CreateShipmentData): Promise<any> {
    return this.prisma.customsShipment.create({
      data: {
        company_id: data.companyId,
        shipment_number: data.shipmentNumber,
        supplier_id: data.supplierId,
        customs_broker_id: data.customsBrokerId,
        incoterm: data.incoterm ?? 'FOB',
        currency_code: data.currencyCode ?? 'USD',
        transport_mode: data.transportMode ?? 'MARITIMO',
        origin_country_code: data.originCountryCode ?? 'CN',
        destination_customs: data.destinationCustoms ?? '118',
        etd_date: data.etdDate,
        eta_date: data.etaDate,
        order_reference: data.orderReference,
        status: ShipmentStatus.BORRADOR as any,
      },
      include: {
        supplier: true,
        customs_broker: true,
      },
    });
  }

  async updateShipmentStatus(
    id: string,
    companyId: string,
    status: ShipmentStatus,
  ): Promise<any> {
    return this.prisma.customsShipment.update({
      where: { id },
      data: { status: status as any },
    });
  }

  private enrichShipment(shipment: any): any {
    if (!shipment || typeof shipment !== 'object') return shipment;
    const hasRelations =
      'supplier' in shipment ||
      'customs_broker' in shipment ||
      'orders' in shipment ||
      'documents' in shipment;
    if (!hasRelations) return shipment;

    const firstOrder =
      Array.isArray(shipment.orders) && shipment.orders.length > 0 ? shipment.orders[0] : null;
    const blDoc = Array.isArray(shipment.documents)
      ? shipment.documents.find((d: any) => d.document_type === 'TRA')
      : null;

    return {
      ...shipment,
      supplier_name:
        shipment.supplier?.business_name || firstOrder?.supplier_name || shipment.supplier_name,
      broker_name: shipment.customs_broker?.business_name || shipment.broker_name,
      origin_port:
        firstOrder?.port_of_origin || shipment.supplier?.port_origin || shipment.origin_port,
      destination_port:
        firstOrder?.port_of_destination ||
        shipment.destination_customs ||
        shipment.destination_port,
      order_reference: firstOrder?.order_number || shipment.order_reference,
      transport_doc_number:
        blDoc?.document_number || shipment.supplier?.bl_number || shipment.transport_doc_number,
    };
  }

  async findShipmentById(id: string, companyId: string): Promise<any | null> {
    const shipment = await this.prisma.customsShipment.findFirst({
      where: {
        company_id: companyId,
        OR: [{ id }, { shipment_number: id }],
      },
      include: {
        supplier: true,
        customs_broker: true,
        documents: true,
        events: {
          orderBy: { event_timestamp: 'desc' },
        },
        declarations: {
          include: {
            items: true,
            settlements: true,
          },
        },
        local_expenses: true,
        landed_cost_sheet: true,
        orders: {
          select: {
            id: true,
            order_number: true,
            issue_date: true,
            supplier_name: true,
            supplier_country: true,
            port_of_origin: true,
            port_of_destination: true,
            incoterm: true,
            currency_code: true,
            total_fob: true,
            estimated_freight: true,
            estimated_insurance: true,
            proforma_number: true,
            current_stage_index: true,
            current_stage: true,
            items: {
              select: {
                id: true,
                product_code: true,
                description: true,
                hs_code: true,
                quantity: true,
                unit_price_fob: true,
                total_fob: true,
                unit_code: true,
              },
            },
            documents: {
              select: {
                id: true,
                document_type: true,
                document_number: true,
                file_name: true,
                storage_url: true,
                stage_index: true,
              },
            },
          },
          take: 1,
        },
      },
    });
    return this.enrichShipment(shipment);
  }

  async findShipmentByNumber(
    shipmentNumber: string,
    companyId: string,
  ): Promise<any | null> {
    return this.prisma.customsShipment.findFirst({
      where: {
        company_id: companyId,
        shipment_number: shipmentNumber,
      },
      include: {
        supplier: true,
        customs_broker: true,
        documents: true,
        events: true,
      },
    });
  }

  async listShipments(
    options: ShipmentFilterOptions,
  ): Promise<{ data: any[]; total: number }> {
    const { companyId, status, search, page = 1, limit = 10 } = options;
    const skip = (page - 1) * limit;

    const where: any = { company_id: companyId };
    if (status) {
      where.status = status;
    }
    if (search) {
      where.OR = [
        { shipment_number: { contains: search, mode: 'insensitive' } },
        { order_reference: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.customsShipment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { created_at: 'desc' },
        include: {
          supplier: true,
          customs_broker: true,
          documents: {
            select: {
              id: true,
              document_type: true,
              document_number: true,
              issue_date: true,
              issuer_name: true,
              storage_url: true,
            },
          },
          orders: {
            select: {
              id: true,
              order_number: true,
              supplier_name: true,
              supplier_country: true,
              port_of_origin: true,
              port_of_destination: true,
              current_stage_index: true,
              current_stage: true,
            },
            take: 1,
          },
          _count: {
            select: {
              documents: true,
              declarations: true,
              events: true,
            },
          },
        },
      }),
      this.prisma.customsShipment.count({ where }),
    ]);

    return { data: data.map((row) => this.enrichShipment(row)), total };
  }

  async updateShipmentDetails(
    id: string,
    companyId: string,
    data: {
      customsBrokerId?: string | null;
      destinationCustoms?: string;
      etdDate?: Date | null;
      etaDate?: Date | null;
      blNumber?: string;
      issuerName?: string;
      issueDate?: Date;
    },
  ): Promise<any> {
    const updatePayload: Record<string, any> = {};
    if (data.customsBrokerId !== undefined) updatePayload.customs_broker_id = data.customsBrokerId;
    if (data.destinationCustoms !== undefined) updatePayload.destination_customs = data.destinationCustoms;
    if (data.etdDate !== undefined) updatePayload.etd_date = data.etdDate;
    if (data.etaDate !== undefined) updatePayload.eta_date = data.etaDate;

    if (Object.keys(updatePayload).length > 0) {
      await this.prisma.customsShipment.updateMany({
        where: { id, company_id: companyId },
        data: updatePayload,
      });
    }

    if (data.blNumber) {
      const existingBl = await this.prisma.customsDocument.findFirst({
        where: { shipment_id: id, document_type: 'TRA' },
      });
      if (existingBl) {
        await this.prisma.customsDocument.update({
          where: { id: existingBl.id },
          data: {
            document_number: data.blNumber,
            issuer_name: data.issuerName ?? existingBl.issuer_name,
          },
        });
      } else {
        await this.prisma.customsDocument.create({
          data: {
            shipment_id: id,
            document_type: 'TRA',
            document_number: data.blNumber,
            issue_date: data.issueDate ?? new Date(),
            issuer_name: data.issuerName ?? 'Transportista Internacional',
            storage_url: '',
          },
        });
      }
    }

    return this.findShipmentById(id, companyId);
  }

  async findDuplicateBlNumber(
    blNumber: string,
    excludeShipmentId: string,
    companyId: string,
  ): Promise<string | null> {
    const existing = await this.prisma.customsDocument.findFirst({
      where: {
        document_type: 'TRA',
        document_number: blNumber,
        shipment_id: { not: excludeShipmentId },
        shipment: {
          company_id: companyId,
          status: { not: 'CANCELADO' },
        },
      },
      include: {
        shipment: {
          select: { shipment_number: true },
        },
      },
    });
    return existing?.shipment?.shipment_number ?? null;
  }

  async findBrokerById(
    brokerId: string,
  ): Promise<{
    id: string;
    broker_code: string;
    business_name: string;
    jurisdiction: string;
    mandate_active: boolean;
  } | null> {
    if (!(this.prisma as any).customsBroker) return null;
    return (this.prisma as any).customsBroker.findUnique({
      where: { id: brokerId },
      select: {
        id: true,
        broker_code: true,
        business_name: true,
        jurisdiction: true,
        mandate_active: true,
      },
    });
  }

  async syncLinkedOrderFromShipment(
    shipmentId: string,
    companyId: string,
    payload: {
      stageIndex?: number;
      stageName?: string;
      documentType?: string;
      documentNumber?: string;
      fileName?: string;
      storageUrl?: string;
      notes?: string;
      registeredBy?: string;
    },
  ): Promise<void> {
    if (!(this.prisma as any).importOrder) return;
    const order = await (this.prisma as any).importOrder.findFirst({
      where: { shipment_id: shipmentId, company_id: companyId },
    });
    if (!order) return;

    if (
      typeof payload.stageIndex === 'number' &&
      payload.stageIndex > (order.current_stage_index ?? 0)
    ) {
      const nextOrderStatus =
        payload.stageIndex >= 13
          ? 'COSTEADA'
          : payload.stageIndex >= 10
            ? 'CON_LEVANTE'
            : payload.stageIndex >= 7
              ? 'EN_DESPACHO'
              : payload.stageIndex >= 5
                ? 'ARRIBADA'
                : payload.stageIndex >= 3
                  ? 'EN_TRANSITO'
                  : order.status;

      await (this.prisma as any).importOrder.update({
        where: { id: order.id },
        data: {
          current_stage_index: payload.stageIndex,
          current_stage: payload.stageName ?? order.current_stage,
          status: nextOrderStatus,
        },
      });
    }

    if (payload.documentType && payload.documentNumber && (this.prisma as any).importOrderDocument) {
      const exists = await (this.prisma as any).importOrderDocument.findFirst({
        where: {
          order_id: order.id,
          document_type: payload.documentType,
          document_number: payload.documentNumber,
        },
      });
      if (!exists) {
        await (this.prisma as any).importOrderDocument.create({
          data: {
            order_id: order.id,
            stage_index: payload.stageIndex ?? 3,
            stage_name: payload.stageName ?? 'Embarque',
            document_type: payload.documentType,
            document_number: payload.documentNumber,
            file_name: payload.fileName ?? `${payload.documentType}_${payload.documentNumber}`,
            storage_url: payload.storageUrl ?? '',
            uploaded_by: payload.registeredBy ?? 'Tránsito y Arribo',
          },
        });
      }
    }
  }

  async addDocument(data: AddDocumentData): Promise<any> {
    return this.prisma.customsDocument.create({
      data: {
        shipment_id: data.shipmentId,
        document_type: data.documentType,
        document_number: data.documentNumber,
        issue_date: data.issueDate,
        issuer_name: data.issuerName,
        storage_url: data.storageUrl,
        vuce_dr_number: data.vuceDrNumber,
      },
    });
  }

  async addEvent(data: AddEventData): Promise<any> {
    return this.prisma.customsEvent.create({
      data: {
        shipment_id: data.shipmentId,
        event_type: data.eventType,
        event_timestamp: data.eventTimestamp,
        event_value: data.eventValue,
        reference_code: data.referenceCode,
        registered_by: data.registeredBy,
      },
    });
  }

  async getShipmentEvents(shipmentId: string): Promise<any[]> {
    return this.prisma.customsEvent.findMany({
      where: { shipment_id: shipmentId },
      orderBy: { event_timestamp: 'desc' },
    });
  }

  async getShipmentDocuments(shipmentId: string): Promise<any[]> {
    return this.prisma.customsDocument.findMany({
      where: { shipment_id: shipmentId },
      orderBy: { issue_date: 'desc' },
    });
  }
}
