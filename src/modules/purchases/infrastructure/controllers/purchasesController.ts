import {
  Body,
  Controller,
  UnauthorizedException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentCompany } from '../../../../common/decorators';
import { CurrentUser } from '../../../auth/infrastructure/decorators/currentUserDecorator';
import type { TokenPayload } from '../../../auth/domain/ports/tokenServicePort';
import { WarehouseAccessService } from '../../../auth/application/services/warehouseAccessService';
import { AuthGuard } from '../../../auth/infrastructure/guards/authGuard';
import { PurchasesService } from '../../application/services/purchasesService';
import { CreatePurchaseDto } from '../../application/dto/createPurchaseDto';
import { ConfirmImportPurchaseDto, PayPurchaseDto } from '../../application/dto/payPurchaseDto';
import { CreateManualPayableDto } from '../../application/dto/createManualPayableDto';
import { ReceivePurchaseDto } from '../../application/dto/receivePurchaseDto';
import { CreateSupplierCreditNoteDto } from '../../application/dto/supplierCreditNoteDto';
import {
  mapPurchaseRecord,
  mapPurchasesListResponse,
  requirePurchaseCompanyId,
} from '../../application/mappers/purchaseResponseMapper';

/**
 * Controlador del Módulo Autónomo de Compras (Fase 1).
 * Rutas bajo /api/v1/purchases para desacoplar compras de inventario.
 */
@Controller('api/v1/purchases')
@UseGuards(AuthGuard)
export class PurchasesController {
  constructor(
    private readonly purchasesService: PurchasesService,
    private readonly warehouseAccess: WarehouseAccessService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createPurchase(
    @Body() dto: CreatePurchaseDto,
    @CurrentCompany() companyId?: string,
    @CurrentUser() user?: TokenPayload,
  ) {
    if (!user) throw new UnauthorizedException('Usuario requerido.');
    await this.warehouseAccess.assertWarehouse(user, (dto.warehouseCode ?? 'ALM-01').toUpperCase());
    return this.purchasesService.createPurchase(requirePurchaseCompanyId(companyId), dto);
  }

  @Get(':id/payments')
  async listPayments(@Param('id') id: string, @CurrentCompany() companyId?: string) {
    return this.purchasesService.listPayments(requirePurchaseCompanyId(companyId), id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelPurchase(@Param('id') id: string, @CurrentCompany() companyId?: string) {
    return this.purchasesService.cancelPurchase(requirePurchaseCompanyId(companyId), id);
  }

  @Get(':id/credit-notes')
  async creditNotes(@Param('id') id: string, @CurrentCompany() companyId?: string) {
    return this.purchasesService.listSupplierCreditNotes(requirePurchaseCompanyId(companyId), id);
  }

  @Post(':id/credit-notes')
  @HttpCode(HttpStatus.CREATED)
  async createCreditNote(@Param('id') id: string, @Body() dto: CreateSupplierCreditNoteDto, @CurrentCompany() companyId?: string, @CurrentUser() user?: TokenPayload) {
    return this.purchasesService.createSupplierCreditNote(requirePurchaseCompanyId(companyId), id, dto, user?.sub);
  }

  @Post(':id/pay')
  @HttpCode(HttpStatus.OK)
  async payPurchase(
    @Param('id') id: string,
    @Body() dto: PayPurchaseDto,
    @CurrentCompany() companyId?: string,
    @CurrentUser() user?: TokenPayload,
  ) {
    const actor = (user as any)?.fullName || (user as any)?.email || user?.sub;
    return this.purchasesService.payPurchase(requirePurchaseCompanyId(companyId), id, dto, actor);
  }

  @Post(':id/confirm-import')
  @HttpCode(HttpStatus.OK)
  async confirmImportPurchase(
    @Param('id') id: string,
    @Body() dto: ConfirmImportPurchaseDto,
    @CurrentCompany() companyId?: string,
    @CurrentUser() user?: TokenPayload,
  ) {
    const actor = (user as any)?.fullName || (user as any)?.email || user?.sub;
    return this.purchasesService.confirmImportPurchase(requirePurchaseCompanyId(companyId), id, dto, actor);
  }

  @Get('suppliers/:doc/statement')
  async supplierStatement(
    @Param('doc') doc: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @CurrentCompany() companyId?: string,
  ) {
    return this.purchasesService.supplierStatement(requirePurchaseCompanyId(companyId), doc, {
      limit: limit === undefined ? undefined : Number(limit),
      offset: offset === undefined ? undefined : Number(offset),
    });
  }

  @Post('payables')
  @HttpCode(HttpStatus.CREATED)
  async createManualPayable(@Body() dto: CreateManualPayableDto, @CurrentCompany() companyId?: string) {
    return this.purchasesService.createManualPayable(requirePurchaseCompanyId(companyId), dto);
  }

  @Get('payables')
  async listPayables(@CurrentCompany() companyId?: string) {
    return this.purchasesService.listPayables(requirePurchaseCompanyId(companyId));
  }

  @Get()
  async listPurchases(@CurrentCompany() companyId?: string) {
    const purchases = await this.purchasesService.listPurchases(requirePurchaseCompanyId(companyId));
    return mapPurchasesListResponse(purchases, true);
  }

  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  async receivePurchase(@Param('id') id: string, @Body() dto: ReceivePurchaseDto, @CurrentCompany() companyId?: string, @CurrentUser() user?: TokenPayload) {
    if (!user) throw new UnauthorizedException('Usuario requerido.');
    const compra = await this.purchasesService.getPurchaseById(requirePurchaseCompanyId(companyId), id);
    await this.warehouseAccess.assertWarehouse(user, (compra as any).warehouse_code ?? (compra as any).warehouseCode);
    return this.purchasesService.receivePurchase(requirePurchaseCompanyId(companyId), id, dto);
  }

  @Get(':id')
  async getPurchaseById(
    @Param('id') id: string,
    @CurrentCompany() companyId?: string,
  ) {
    const purchase = await this.purchasesService.getPurchaseById(
      requirePurchaseCompanyId(companyId),
      id,
    );
    return mapPurchaseRecord(purchase, { includeExtended: true, includeItemsCount: false });
  }

  /** Reintenta el asiento de una compra que quedó sin contabilizar. */
  @Post(':id/post-accounting')
  @HttpCode(HttpStatus.OK)
  async postAccounting(@Param('id') id: string, @CurrentCompany() companyId?: string) {
    return this.purchasesService.postAccounting(requirePurchaseCompanyId(companyId), id);
  }
}
