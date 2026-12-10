export class SunatTable6VO {
  private static readonly VALID_UNITS: Record<string, string> = {
    NIU: 'UNIDAD (BIENES)',
    KGM: 'KILOGRAMOS',
    LTR: 'LITROS',
    GLI: 'GALÓN INGLÉS (4.545956 L)',
    GLL: 'US GALÓN (3.7843 L)',
    MTR: 'METROS',
    MTK: 'METROS CUADRADOS',
    MTQ: 'METROS CUBICOS',
    BX: 'CAJAS',
    PK: 'PAQUETES',
    PA: 'PAQUETES',
    BG: 'BOLSA',
    BLS: 'BOLSA',
    BJ: 'BALDE',
    BAL: 'BALDE',
    BO: 'BOTELLAS',
    BOT: 'BOTELLA',
    BL: 'BALAS',
    FDO: 'FARDO',
    CA: 'LATAS',
    CT: 'CARTONES',
    CY: 'CILINDRO',
    CIL: 'CILINDRO',
    DR: 'TAMBOR',
    FOT: 'PIES',
    INH: 'PULGADAS',
    YRD: 'YARDAS',
    KT: 'KIT',
    PR: 'PARES',
    PL: 'PLANCHAS',
    RO: 'ROLLOS',
    ROL: 'ROLLO',
    TU: 'TUBOS',
    MIL: 'MILLARES',
    MLL: 'MILLONES DE UNIDADES',
    KWH: 'KILOVATIO HORA',
    OZ: 'ONZAS',
    SET: 'JUEGO / CONJUNTO',
    DZN: 'DOCENAS',
    GRM: 'GRAMOS',
    TNE: 'TONELADAS',
    ZZ: 'UNIDAD DE MEDIDA DE SERVICIOS / MUTUO ACUERDO',
  };

  private readonly _code: string;

  constructor(code: string) {
    const sanitized = (code || '').trim().toUpperCase();
    if (!SunatTable6VO.VALID_UNITS[sanitized]) {
      throw new Error(
        `Código de unidad de medida "${sanitized}" no es válido según Tabla 6 SUNAT.`,
      );
    }
    this._code = sanitized;
  }

  get code(): string {
    return this._code;
  }

  get description(): string {
    return SunatTable6VO.VALID_UNITS[this._code];
  }

  static isValid(code: string): boolean {
    return Boolean(SunatTable6VO.VALID_UNITS[(code || '').trim().toUpperCase()]);
  }
}

