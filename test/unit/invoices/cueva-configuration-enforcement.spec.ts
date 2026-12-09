import { cuevaAuthTestImports, cuevaSecurityPrisma } from '../../fixtures/cuevaSecurityPrisma';
import { PrismaService } from '../../../src/database/prismaService';
import { Controller, Get, Put, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_INTERCEPTOR } from '@nestjs/core';
import request from 'supertest';
import { ConfigurationAdminInterceptor } from '../../../src/common/interceptors/configurationAdminInterceptor';
import { AuthGuard } from '../../../src/modules/auth/infrastructure/guards/authGuard';
import { TOKEN_SERVICE_PORT } from '../../../src/modules/auth/domain/ports/tokenServicePort';
import { MENU_CATALOG } from '../../../src/modules/auth/domain/menuCatalog';
import { MenuPermissionsService } from '../../../src/modules/auth/application/services/menuPermissionsService';
@Controller('api/v1') @UseGuards(AuthGuard)
class ConfigFixture {
 @Put('accounting/rules') rules(){return{ok:true};}
 @Put('master-data/currencies') currency(){return{ok:true};}
 @Put('master-data/partners/one') partner(){return{ok:true};}
 @Get('invoices/config') fiscal(){return{ok:true};}
 @Get('sire/configuracion/status') sire(){return{ok:true};}
}
it('la configuración exige ADMIN también al invocar endpoints directos; lectura compartida y alta de cliente siguen operativas',async()=>{
 let role='CONTADOR';const module=await Test.createTestingModule({imports:cuevaAuthTestImports,controllers:[ConfigFixture],providers:[AuthGuard,{provide:TOKEN_SERVICE_PORT,useValue:{verifyToken:()=>({sub:'actor',companyId:'tenant',role})}},{provide:APP_INTERCEPTOR,useClass:ConfigurationAdminInterceptor}]}).overrideProvider(PrismaService).useValue(cuevaSecurityPrisma(()=>({sub:'actor',companyId:'tenant',role}))).compile();const app=module.createNestApplication();await app.init();
 try {const auth=(method:'get'|'put',url:string)=>request(app.getHttpServer())[method](url).set('Authorization','Bearer local');
  await auth('put','/api/v1/accounting/rules').expect(403);await auth('put','/API/V1/ACCOUNTING/RULES').expect(403);await auth('put','/api/v1/master-data/currencies').expect(403);await auth('get','/api/v1/sire/configuracion/status').expect(403);
  await auth('get','/api/v1/invoices/config').expect(200);await auth('put','/api/v1/master-data/partners/one').expect(200);
  role='ADMIN';await auth('put','/api/v1/accounting/rules').expect(200);await auth('put','/api/v1/master-data/currencies').expect(200);await auth('get','/api/v1/sire/configuracion/status').expect(200);
 } finally {await app.close();}
});

it('los menús de configuración M1 quedan reservados a ADMIN y bloquean asignación a otros roles', async () => {
 for (const code of ['MENU_INVOICES_CONFIGURACION', 'MENU_INVOICES_CONFIGURACION_PRECIOS']) {
  const entry = MENU_CATALOG.find((m) => m.code === code);
  expect(entry).toMatchObject({ roles: ['ADMIN'], reservedAdmin: true });
 }
 const prisma = cuevaSecurityPrisma(() => ({ sub: 'admin', companyId: 'tenant', role: 'ADMIN' }), {
  companySetting: { findUnique: async () => null },
  roleMenuPermission: { findMany: async () => [] },
  $transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma),
 });
 const svc = new MenuPermissionsService(prisma as never);
 const opMenus = await svc.forRole('tenant', 'OPERADOR_FACTURACION', [{ moduleCode: 'M1', canView: true }]);
 expect(opMenus.find((m) => m.code === 'MENU_INVOICES_CONFIGURACION')?.canView).toBe(false);
 expect(opMenus.find((m) => m.code === 'MENU_INVOICES_CONFIGURACION_PRECIOS')?.canView).toBe(false);
 await expect(svc.replace('tenant', [{ role: 'OPERADOR_FACTURACION', menuCode: 'MENU_INVOICES_CONFIGURACION', canView: true }], 'admin')).rejects.toThrow('reservado a ADMIN');
 await expect(svc.replace('tenant', [{ role: 'CONTADOR', menuCode: 'MENU_INVOICES_CONFIGURACION_PRECIOS', canView: true }], 'admin')).rejects.toThrow('reservado a ADMIN');
});
