import { Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../../../database/prismaService';
import { Prisma } from '../../../../generated/client/client';
import { InvoiceStatus } from '../../../../generated/client/enums';
import { CertificateService } from '../../../sunat/certificate.service';
import {
  IssuerConfigResolver,
  type IssuerContext,
} from '../../../sunat/issuerConfigResolver';
import { SUNAT_BILL_SERVICE_URLS } from '../../../sunat/soap/soap.constants';
import {
  extractSunatCode,
  parseSendBillResponse,
} from '../../../sunat/soap/soap-envelope';
import { SunatSoapClient } from '../../../sunat/soap/sunat-soap.client';
import { endpointCoherente } from '../../../sunat/soap/sunatBillTypes';
import {
  SUNAT_CODE_NO_ENCONTRADO,
  type StatusCdrResult,
} from '../../../sunat/soap/sunatStatusCdrOperation';
import {
  construirSobreGetStatus,
  extraerEtiqueta,
  parseGetStatusResponse,
} from '../../../sunat/soap/sunatSummaryOperations';

const AUTH_FAULT_CODES = new Set([
  '0101',
  '0102',
  '0103',
  '0104',
  '0105',
  '0106',
  '0111',
  '0112',
  '0113',
]);
const DIAGNOSTIC_TICKET = '0000000000000';
const DIAGNOSTIC_TIMEOUT_MS = 8000;
const BETA_CONSULT_SERVICE_URL = SUNAT_BILL_SERVICE_URLS.beta.replace(
  /\/billService$/,
  '/billConsultService',
);

export type SunatConnectionCredentialsStatus =
  | 'NO_VERIFICADAS'
  | 'VERIFICADAS_EN_BETA'
  | 'RECHAZADAS'
  | 'NO_VERIFICABLE';

export interface SunatConnectionTestResult {
  entorno: 'BETA';
  conectado: boolean;
  credenciales: SunatConnectionCredentialsStatus;
  codigo: string | null;
  mensaje: string;
  latencia_ms: number;
  certificado: {
    estado:
      | 'VIGENTE'
      | 'VENCIDO'
      | 'AUN_NO_VIGENTE'
      | 'INVALIDO'
      | 'NO_CONFIGURADO';
    vence_el: string | null;
  };
}

interface ReferenceInvoice {
  id: string;
  ruc_emisor: string;
  tipo_comprobante: string;
  serie: string;
  correlativo: number;
}

function normalizeSunatCode(code: string | null | undefined): string | null {
  const trimmed = code?.trim();
  if (!trimmed) return null;
  return /^\d{1,4}$/.test(trimmed) ? trimmed.padStart(4, '0') : trimmed;
}

function isAuthFaultCode(code: string | null | undefined): boolean {
  const normalized = normalizeSunatCode(code);
  return normalized !== null && AUTH_FAULT_CODES.has(normalized);
}

/**
 * Diagnóstico de conectividad y credenciales SOL en entorno beta usando solo
 * operaciones de consulta (`getStatus` y `getStatusCdr`), jamás `sendBill` ni
 * `sendSummary`. Destino beta fijo y sin redirects en `getStatus`.
 */
@Injectable()
export class SunatConnectionTestService {
  constructor(
    private readonly resolver: IssuerConfigResolver,
    private readonly certificates: CertificateService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly soapClient?: SunatSoapClient,
  ) {}

  async test(companyId: string): Promise<SunatConnectionTestResult> {
    const started = Date.now();
    const result: SunatConnectionTestResult = {
      entorno: 'BETA',
      conectado: false,
      credenciales: 'NO_VERIFICADAS',
      codigo: null,
      mensaje: 'No se pudo verificar la conexión beta.',
      latencia_ms: 0,
      certificado: { estado: 'INVALIDO', vence_el: null },
    };

    try {
      const context = await this.resolver.resolve(companyId);
      result.certificado = this.inspectCertificado(context);

      if (!context.sol) {
        result.mensaje =
          'Configure las credenciales SOL antes de probar la conexión beta. La vigencia del certificado se informa por separado.';
        return result;
      }

      const connectivity = await this.probeConnectivity(context.sol);
      if (isAuthFaultCode(connectivity.faultCode)) {
        result.codigo = normalizeSunatCode(connectivity.faultCode);
        result.credenciales = 'RECHAZADAS';
        result.mensaje =
          'No se confirmó conectividad mediante getStatus porque SUNAT beta rechazó las credenciales o el perfil SOL. La vigencia del certificado se informa por separado.';
        return result;
      }

      if (!connectivity.wellFormed) {
        result.codigo = connectivity.faultCode ?? connectivity.statusCode;
        result.mensaje =
          'SUNAT beta no devolvió una respuesta getStatus válida, por lo que no se confirmó conectividad ni se pudieron verificar las credenciales SOL. La vigencia del certificado se informa por separado.';
        return result;
      }

      // getStatus responde 0127 sin autenticar credenciales; solo acredita conectividad.
      result.conectado = true;
      result.codigo = connectivity.statusCode;

      await this.verifyCredentialsWithStatusCdr(companyId, context, result);
    } catch {
      result.mensaje = result.conectado
        ? 'Conectividad con SUNAT beta confirmada (getStatus), pero no se pudo completar la verificación de credenciales SOL (esto no afirma que estén mal). La vigencia del certificado se informa por separado.'
        : 'No se pudo completar la prueba de conectividad con SUNAT beta; las credenciales SOL no pudieron verificarse. La vigencia del certificado se informa por separado.';
    } finally {
      result.latencia_ms = Date.now() - started;
    }

    return result;
  }

  private inspectCertificado(
    context: IssuerContext,
  ): SunatConnectionTestResult['certificado'] {
    try {
      const certificate = this.certificates.inspectCertificate(context);
      const now = Date.now();
      return {
        estado:
          certificate.validFrom.getTime() > now
            ? 'AUN_NO_VIGENTE'
            : certificate.validTo.getTime() < now
              ? 'VENCIDO'
              : 'VIGENTE',
        vence_el: certificate.validTo.toISOString(),
      };
    } catch {
      return {
        estado: context.certificate ? 'INVALIDO' : 'NO_CONFIGURADO',
        vence_el: null,
      };
    }
  }

  private async probeConnectivity(sol: NonNullable<IssuerContext['sol']>) {
    const body = construirSobreGetStatus({
      ticket: DIAGNOSTIC_TICKET,
      credentials: { usuario: sol.username, clave: sol.password },
    });
    const response = await fetch(SUNAT_BILL_SERVICE_URLS.beta, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: '"urn:oasis:names:specification:ubl:dsig:enveloped:xades"',
      },
      body,
      signal: AbortSignal.timeout(DIAGNOSTIC_TIMEOUT_MS),
    });
    const xml = await response.text();
    const parsed = parseGetStatusResponse(xml);
    const fault = parseSendBillResponse(xml).fault;
    const faultCode = extractSunatCode(fault?.faultCode, fault?.faultString);
    const wellFormed =
      response.ok &&
      !fault &&
      Boolean(parsed.statusCode?.trim()) &&
      /<(?:\w+:)?getStatusResponse\b/i.test(xml);

    return {
      wellFormed,
      statusCode: parsed.statusCode?.trim() || null,
      fault,
      faultCode,
    };
  }

  private async verifyCredentialsWithStatusCdr(
    companyId: string,
    context: IssuerContext,
    result: SunatConnectionTestResult,
  ): Promise<void> {
    let reference: ReferenceInvoice | null = null;
    try {
      reference = await this.findReferenceInvoice(companyId, context.ruc);
    } catch {
      result.credenciales = 'NO_VERIFICABLE';
      result.mensaje =
        'Conectividad con SUNAT beta confirmada (getStatus). No se pudo consultar un comprobante de referencia en la base de datos para verificar las credenciales SOL (esto no afirma que estén mal). La vigencia del certificado se informa por separado.';
      return;
    }

    if (!reference || (context.ruc && reference.ruc_emisor !== context.ruc)) {
      result.credenciales = 'NO_VERIFICABLE';
      result.mensaje =
        'Conectividad con SUNAT beta confirmada (getStatus), pero las credenciales SOL no son verificables porque no existe un comprobante aceptado por SUNAT con CDR (serie F) para consultar en beta; esto no afirma que las credenciales estén mal. La vigencia del certificado se informa por separado.';
      return;
    }

    const consultEndpoint = this.resolveBetaConsultEndpoint(context);
    const client =
      this.soapClient ??
      new SunatSoapClient({
        endpoint: SUNAT_BILL_SERVICE_URLS.beta,
        timeoutMs: DIAGNOSTIC_TIMEOUT_MS,
      });

    let cdrResult: StatusCdrResult;
    try {
      cdrResult = await client.getStatusCdr(
        {
          rucEmisor: reference.ruc_emisor,
          tipoComprobante: reference.tipo_comprobante,
          serie: reference.serie,
          correlativo: reference.correlativo,
          credentials: context.sol,
        },
        { endpoint: consultEndpoint },
      );
    } catch {
      result.codigo = null;
      result.credenciales = 'NO_VERIFICABLE';
      result.mensaje =
        'Conectividad con SUNAT beta confirmada (getStatus), pero la consulta getStatusCdr del comprobante de referencia no respondió a tiempo o falló por red; la consulta beta no permitió verificar las credenciales SOL y no afirma que estén mal. La vigencia del certificado se informa por separado.';
      return;
    }

    const cdrFault = cdrResult.rawResponse
      ? parseSendBillResponse(cdrResult.rawResponse).fault
      : null;
    const cdrFaultCode = extractSunatCode(
      cdrFault?.faultCode,
      cdrFault?.faultString,
    );

    const cdrPayload =
      cdrResult.applicationResponse ??
      (cdrResult.rawResponse
        ? extraerEtiqueta(cdrResult.rawResponse, 'content')
        : null);

    const authCode = isAuthFaultCode(cdrFaultCode)
      ? normalizeSunatCode(cdrFaultCode)
      : !cdrPayload && isAuthFaultCode(cdrResult.responseCode)
        ? normalizeSunatCode(cdrResult.responseCode)
        : null;

    if (authCode) {
      result.codigo = authCode;
      result.credenciales = 'RECHAZADAS';
      result.mensaje =
        'Conectividad con SUNAT beta confirmada (getStatus), pero SUNAT beta rechazó las credenciales o el perfil SOL al consultar el CDR de referencia (getStatusCdr). La vigencia del certificado se informa por separado.';
      return;
    }

    if (cdrFault) {
      result.codigo = cdrFaultCode;
      result.credenciales = 'NO_VERIFICABLE';
      result.mensaje =
        'Conectividad con SUNAT beta confirmada (getStatus), pero la consulta getStatusCdr devolvió una respuesta no concluyente; no permitió verificar las credenciales SOL y no afirma que las credenciales estén mal. La vigencia del certificado se informa por separado.';
      return;
    }

    const normalizedResponseCode = normalizeSunatCode(cdrResult.responseCode);
    const notFoundOnReference =
      normalizedResponseCode === SUNAT_CODE_NO_ENCONTRADO ||
      normalizedResponseCode === '0011';
    const httpOk =
      cdrResult.httpStatus === undefined ||
      (cdrResult.httpStatus >= 200 && cdrResult.httpStatus < 300);

    if (
      httpOk &&
      !notFoundOnReference &&
      Boolean(cdrPayload && cdrPayload.trim().length > 0)
    ) {
      result.conectado = true;
      result.codigo = cdrResult.responseCode ?? '0';
      result.credenciales = 'VERIFICADAS_EN_BETA';
      result.mensaje =
        'Conectividad con SUNAT beta confirmada (getStatus) y credenciales SOL verificadas en beta mediante consulta de CDR (getStatusCdr). La vigencia del certificado se informa por separado.';
      return;
    }

    result.codigo = cdrResult.responseCode ?? null;
    result.credenciales = 'NO_VERIFICABLE';
    result.mensaje = notFoundOnReference
      ? 'Conectividad con SUNAT beta confirmada (getStatus), pero SUNAT beta no encontró el comprobante de referencia en getStatusCdr; la consulta beta no permitió verificar las credenciales SOL y no afirma que las credenciales estén mal. La vigencia del certificado se informa por separado.'
      : 'Conectividad con SUNAT beta confirmada (getStatus), pero la consulta getStatusCdr no entregó un CDR ni una respuesta concluyente; no permitió verificar las credenciales SOL y no afirma que las credenciales estén mal. La vigencia del certificado se informa por separado.';
  }

  private async findReferenceInvoice(
    companyId: string,
    issuerRuc?: string,
  ): Promise<ReferenceInvoice | null> {
    if (!this.prisma?.invoice?.findFirst) return null;
    return this.prisma.invoice.findFirst({
      where: {
        company_id: companyId,
        ...(issuerRuc ? { ruc_emisor: issuerRuc } : {}),
        estado: InvoiceStatus.ACEPTADO,
        serie: { startsWith: 'F', mode: 'insensitive' },
        OR: [
          { cdr_sunat: { not: Prisma.AnyNull } },
          { cdr_storage_url: { not: null } },
        ],
      },
      orderBy: [{ updated_at: 'desc' }, { created_at: 'desc' }],
      select: {
        id: true,
        ruc_emisor: true,
        tipo_comprobante: true,
        serie: true,
        correlativo: true,
      },
    });
  }

  private resolveBetaConsultEndpoint(context: IssuerContext): string {
    // Nunca enviar credenciales de diagnóstico beta a endpoints de producción o ajenos.
    if (
      context.consultEndpoint &&
      endpointCoherente('BETA', context.consultEndpoint)
    ) {
      return context.consultEndpoint;
    }
    return BETA_CONSULT_SERVICE_URL;
  }
}
