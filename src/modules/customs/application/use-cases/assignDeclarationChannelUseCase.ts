import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AssignDeclarationChannelDto } from '../dto/assignDeclarationChannelDto';
import {
  CUSTOMS_REPOSITORY_PORT,
  type ICustomsRepositoryPort,
} from '../../domain/ports/customsRepositoryPort';
import {
  CUSTOMS_SHIPMENT_REPOSITORY_PORT,
  type ICustomsShipmentRepositoryPort,
} from '../../domain/ports/customsShipmentRepositoryPort';
import {
  CUSTOMS_SETTLEMENT_REPOSITORY_PORT,
  type ICustomsSettlementRepositoryPort,
} from '../../domain/ports/customsSettlementRepositoryPort';
import { SettlementStatus } from '../../domain/enums/settlementStatus.enum';
import { ShipmentStatus } from '../../domain/enums/shipmentStatus.enum';

@Injectable()
export class AssignDeclarationChannelUseCase {
  constructor(
    @Inject(CUSTOMS_REPOSITORY_PORT)
    private readonly customsRepository: ICustomsRepositoryPort,
    @Inject(CUSTOMS_SHIPMENT_REPOSITORY_PORT)
    private readonly shipmentRepository: ICustomsShipmentRepositoryPort,
    @Inject(CUSTOMS_SETTLEMENT_REPOSITORY_PORT)
    private readonly settlementRepository: ICustomsSettlementRepositoryPort,
  ) {}

  async execute(
    declarationId: string,
    dto: AssignDeclarationChannelDto,
    companyId: string,
  ): Promise<{
    id: string;
    dua_number: string;
    channel: 'VERDE' | 'NARANJA' | 'ROJO';
    levante_granted: boolean;
    message: string;
  }> {
    const declaration = await this.customsRepository.findDeclarationById(declarationId, companyId);
    if (!declaration || !declaration.id) {
      throw new NotFoundException(`Declaración aduanera '${declarationId}' no encontrada.`);
    }

    const assignedChannel: 'VERDE' | 'NARANJA' | 'ROJO' =
      dto.channel && dto.channel !== 'AUTO'
        ? dto.channel
        : Math.random() < 0.7
          ? 'VERDE'
          : Math.random() < 0.75
            ? 'NARANJA'
            : 'ROJO';

    let linkedShipment: any = null;
    if (declaration.shipmentId) {
      linkedShipment = await this.shipmentRepository.findShipmentById(
        declaration.shipmentId,
        companyId,
      );
      if (
        linkedShipment &&
        ['CON_LEVANTE', 'COSTEADO', 'CERRADO', 'CANCELADO'].includes(linkedShipment.status)
      ) {
        throw new BadRequestException(
          `No se puede cambiar el canal SUNAT porque el expediente ${linkedShipment.shipment_number || declaration.shipmentId} ya se encuentra en estado '${linkedShipment.status}'.`,
        );
      }
    }

    if (this.customsRepository.updateDeclarationChannel) {
      await this.customsRepository.updateDeclarationChannel(
        declaration.id,
        companyId,
        assignedChannel,
      );
    }

    let levanteGranted = false;
    const now = new Date();
    const channelDesc =
      assignedChannel === 'VERDE'
        ? 'Canal VERDE — Levante Inmediato (previo pago CDA)'
        : assignedChannel === 'NARANJA'
          ? 'Canal NARANJA — Revisión Documentaria Aduanas'
          : 'Canal ROJO — Reconocimiento Físico de Mercancía';

    if (declaration.shipmentId) {
      await this.shipmentRepository.addEvent({
        shipmentId: declaration.shipmentId,
        eventType: 'ASIGNACION_CANAL',
        eventTimestamp: now,
        registeredBy: 'SUNAT_CONTROL',
        referenceCode: declaration.duaNumber,
        eventValue: dto.notes?.trim() ? `${channelDesc} · ${dto.notes.trim()}` : channelDesc,
      });

      if (this.shipmentRepository.syncLinkedOrderFromShipment) {
        await this.shipmentRepository.syncLinkedOrderFromShipment(declaration.shipmentId, companyId, {
          stageIndex: 8,
          stageName: 'Canal',
          documentType: 'ASIGNACION_CANAL',
          documentNumber: `CANAL-${assignedChannel}-${declaration.duaNumber}`,
          fileName: `CANAL_${assignedChannel}_${declaration.duaNumber}.pdf`,
          registeredBy: 'SUNAT_CONTROL',
        });
      }

      const settlements = await this.settlementRepository.findSettlementsByDeclarationId(
        declaration.id,
        companyId,
      );
      const hasUnpaid = settlements.some(
        (s) => s.status !== SettlementStatus.PAGADA && s.status !== SettlementStatus.ANULADA,
      );

      if (assignedChannel === 'VERDE' && settlements.length > 0 && !hasUnpaid) {
        levanteGranted = true;
        await this.shipmentRepository.updateShipmentStatus(
          declaration.shipmentId,
          companyId,
          ShipmentStatus.CON_LEVANTE,
        );
        await this.shipmentRepository.addEvent({
          shipmentId: declaration.shipmentId,
          eventType: 'LEVANTE',
          eventTimestamp: now,
          registeredBy: 'DESPACHO_SUNAT',
          referenceCode: declaration.duaNumber,
          eventValue: 'Levante Automático Autorizado SUNAT (Canal VERDE y Tributos Pagados)',
        });
        if (this.shipmentRepository.syncLinkedOrderFromShipment) {
          await this.shipmentRepository.syncLinkedOrderFromShipment(
            declaration.shipmentId,
            companyId,
            {
              stageIndex: 10,
              stageName: 'Levante',
              documentType: 'LEVANTE_AUTORIZADO',
              documentNumber: `LEVANTE-${declaration.duaNumber}`,
              fileName: `LEVANTE_${declaration.duaNumber}.pdf`,
              registeredBy: 'DESPACHO_SUNAT',
            },
          );
        }
      }
    }

    return {
      id: declaration.id,
      dua_number: declaration.duaNumber,
      channel: assignedChannel,
      levante_granted: levanteGranted,
      message: levanteGranted
        ? `Canal ${assignedChannel} asignado y Levante Autorizado otorgado automáticamente.`
        : `Canal SUNAT ${assignedChannel} asignado a la DAM ${declaration.duaNumber}.`,
    };
  }
}
