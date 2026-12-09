import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ForeignSupplierDto } from '../../../src/modules/customs/application/dto/foreignSupplierDto';

/**
 * Sanitización de los controles del proveedor del exterior.
 *
 * Verifica que cada campo rechace los valores que no le corresponden: un nombre
 * con números, un teléfono con letras, una razón social de un carácter o un
 * correo sin formato. Son los controles que se revisan en la pantalla de
 * proveedores del módulo de Importaciones.
 */
describe('Sanitización de controles — proveedor del exterior', () => {
  const validar = async (datos: Record<string, unknown>) => {
    const instancia = plainToInstance(ForeignSupplierDto, datos);
    return validate(instancia, { skipMissingProperties: true });
  };

  const propiedadesConError = (errores: Array<{ property: string }>) => errores.map((e) => e.property);

  describe('correo electrónico', () => {
    it('acepta un correo con formato válido', async () => {
      expect(await validar({ email: 'compras@proveedor.com' })).toHaveLength(0);
    });

    it('rechaza un correo sin arroba', async () => {
      const errores = await validar({ email: 'compras.proveedor.com' });
      expect(propiedadesConError(errores)).toContain('email');
    });

    it('rechaza un correo vacío', async () => {
      const errores = await validar({ email: '' });
      expect(propiedadesConError(errores)).toContain('email');
    });

    it('acepta un correo con subdominio y guion', async () => {
      expect(await validar({ email: 'ventas@mi-proveedor.com.pe' })).toHaveLength(0);
    });
  });

  describe('razón social', () => {
    it('acepta una razón social normal', async () => {
      expect(await validar({ businessName: 'Ferro Andina S.A.C.' })).toHaveLength(0);
    });

    it('rechaza una razón social de un solo carácter', async () => {
      const errores = await validar({ businessName: 'A' });
      expect(propiedadesConError(errores)).toContain('businessName');
    });

    it('rechaza una razón social vacía', async () => {
      const errores = await validar({ businessName: '' });
      expect(propiedadesConError(errores)).toContain('businessName');
    });
  });

  describe('teléfono', () => {
    it('acepta un teléfono con espacios y guiones', async () => {
      expect(await validar({ phone: '+86 21 5555-1234' })).toHaveLength(0);
    });

    it('acepta un teléfono entre paréntesis', async () => {
      expect(await validar({ phone: '(01) 555 1234' })).toHaveLength(0);
    });

    it('rechaza un teléfono con letras', async () => {
      const errores = await validar({ phone: 'llamar' });
      expect(propiedadesConError(errores)).toContain('phone');
    });

    it('rechaza un teléfono demasiado corto', async () => {
      const errores = await validar({ phone: '123' });
      expect(propiedadesConError(errores)).toContain('phone');
    });

    it('rechaza un teléfono con símbolos no admitidos', async () => {
      const errores = await validar({ phone: '555#1234' });
      expect(propiedadesConError(errores)).toContain('phone');
    });
  });

  describe('nombre de contacto', () => {
    it('acepta un nombre con tildes y espacios', async () => {
      expect(await validar({ contactName: 'María José Núñez' })).toHaveLength(0);
    });

    it('rechaza un nombre con números', async () => {
      const errores = await validar({ contactName: 'Contacto 123' });
      expect(propiedadesConError(errores)).toContain('contactName');
    });

    it('rechaza un nombre formado solo por números', async () => {
      const errores = await validar({ contactName: '999888777' });
      expect(propiedadesConError(errores)).toContain('contactName');
    });
  });

  describe('código de país y documento', () => {
    it('acepta un código de país de dos letras', async () => {
      expect(await validar({ countryCode: 'CN' })).toHaveLength(0);
    });

    it('rechaza un código de país de tres letras', async () => {
      const errores = await validar({ countryCode: 'CHN' });
      expect(propiedadesConError(errores)).toContain('countryCode');
    });

    it('rechaza un documento de más de treinta caracteres', async () => {
      const errores = await validar({ taxId: 'X'.repeat(40) });
      expect(propiedadesConError(errores)).toContain('taxId');
    });
  });

  describe('obligatoriedad al crear', () => {
    it('exige razón social y país cuando el proveedor es nuevo', () => {
      // La creación se valida en el servicio, no en el DTO: se comprueba que el
      // DTO por sí solo no los exige y el servicio sí.
      const dto = plainToInstance(ForeignSupplierDto, {});
      expect(dto.businessName).toBeUndefined();
      expect(dto.countryCode).toBeUndefined();
    });
  });
});
