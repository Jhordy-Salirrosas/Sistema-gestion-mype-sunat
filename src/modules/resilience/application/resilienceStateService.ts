import { Injectable, Logger } from '@nestjs/common';
import {
  CircuitBreaker,
  CircuitState,
} from '../infrastructure/circuitBreaker/circuitBreaker';
import { SunatFaultMode } from '../infrastructure/mock/sunat-fault-injection.fixtures';
import { ChaosScenarioDto } from './dto/chaosScenarioDto';

/** Estados operativos posibles del circuito. */
export type CircuitBreakerStatus = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerSnapshot {
  state: CircuitBreakerStatus;
  lastStateChange: string;
  circuitBreakerScope: 'global';
  /** Segundos desde el primer fallo del ciclo hasta la apertura. */
  mttdSeconds: number | null;
  /** Segundos desde la apertura hasta el cierre. */
  mttrSeconds: number | null;
  /** Si el escenario de caos está activo en el servidor. */
  chaosActive: boolean;
  chaos: ChaosScenarioDto | null;
}

/**
 * Estado global del Circuit Breaker y del escenario de caos (M2).
 * La actividad del Dashboard SIRE se consulta por separado desde PostgreSQL.
 */
@Injectable()
export class ResilienceStateService {
  private readonly logger = new Logger(ResilienceStateService.name);

  private readonly breaker = new CircuitBreaker();

  private estadoPrevio: CircuitState = CircuitState.CLOSED;
  private lastStateChange = new Date().toISOString();

  private chaos: ChaosScenarioDto | null = null;

  /** Registra una llamada exitosa a SUNAT. */
  recordSuccess(): void {
    this.breaker.registrarExito();
    this.sincronizarEstado();
  }

  /** Registra una llamada fallida a SUNAT (5xx o timeout). */
  recordFailure(): void {
    this.breaker.registrarFallo();
    this.sincronizarEstado();
  }

  /** Registra una llamada lenta (modo SLOW), que cuenta como exitosa. */
  recordSlow(): void {
    this.breaker.registrarExito();
    this.sincronizarEstado();
  }

  /**
   * Indica si el Circuit Breaker permite llamar a SUNAT ahora.
   *
   * `false` en OPEN (ventana de enfriamiento) o en HALF-OPEN cuando ya hay una
   * peticion de prueba en curso. El worker debe dejar el job en cola cuando
   * recibe `false`: no se toca la red y no se consume un intento del backoff.
   */
  puedeEnviar(): boolean {
    return !this.breaker.estaBloqueando();
  }

  /**
   * Reserva el envío. En HALF-OPEN garantiza que solo una petición de prueba
   * pase a la vez; en CLOSED no limita y en OPEN rechaza.
   */
  reservarEnvio(): boolean {
    return this.breaker.reservarPeticion();
  }

  /** Libera la reserva cuando el envío termina sin un resultado clasificable. */
  liberarEnvio(): void {
    this.breaker.liberarPeticion();
  }

  /**
   * Alimenta el circuito con el resultado de un envio real a SUNAT.
   *
   * `falloRed = true` para red, timeout, 5xx o CDR ilegible (resultados
   * reintentables); `false` para un CDR de negocio, que demuestra que SUNAT
   * esta respondiendo y reinicia los fallos consecutivos.
   */
  registrarResultadoEnvio(falloRed: boolean): void {
    if (falloRed) {
      this.recordFailure();
    } else {
      this.recordSuccess();
    }
  }

  /** Detecta el cambio de estado del circuito para sellar `lastStateChange`. */
  private sincronizarEstado(): void {
    const actual = this.breaker.getState();
    if (actual !== this.estadoPrevio) {
      this.estadoPrevio = actual;
      this.lastStateChange = new Date().toISOString();
      this.logger.log(`Circuit Breaker paso a ${actual}`);
    }
  }

  /**
   * Modo de fallo forzado por el escenario de caos, o null si no hay caos.
   * `SunatMockService` lo consulta antes de resolver el modo por RUC.
   */
  getForcedFaultMode(): SunatFaultMode | null {
    if (!this.chaos) return null;
    if (this.chaos.simulateSunatDown) return SunatFaultMode.SERVICE_UNAVAILABLE;
    if (this.chaos.simulateHighLatency) return SunatFaultMode.SLOW;
    return null;
  }

  /** Activa el escenario de caos. */
  setChaos(dto: ChaosScenarioDto): ChaosScenarioDto {
    this.chaos = dto;
    this.logger.warn(
      `Modo caos activado: sunatDown=${dto.simulateSunatDown} highLatency=${dto.simulateHighLatency} latencyMs=${dto.latencyMs ?? 'por defecto'}`,
    );
    return dto;
  }

  /** Desactiva el caos y vuelve al comportamiento normal del Mock. */
  clearChaos(): void {
    this.chaos = null;
    this.logger.log('Modo caos desactivado');
  }

  /** Escenario activo, o null. */
  getChaos(): ChaosScenarioDto | null {
    return this.chaos;
  }

  /** Estado del circuito compartido, sin métricas de actividad por empresa. */
  snapshot(): CircuitBreakerSnapshot {
    this.sincronizarEstado();
    const estado = this.breaker.getState();

    return {
      state:
        estado === CircuitState.HALF_OPEN
          ? 'HALF_OPEN'
          : (estado as CircuitBreakerStatus),
      lastStateChange: this.lastStateChange,
      circuitBreakerScope: 'global',
      // Tiempos medidos por el propio circuito, no por el cliente.
      mttdSeconds: this.breaker.getMttdSegundos(),
      mttrSeconds: this.breaker.getMttrSegundos(),
      // Estado real del escenario de caos: sin esto la pantalla no puede saber
      // si la caída sigue activa después de recargar.
      chaosActive: this.chaos !== null,
      chaos: this.chaos,
    };
  }
}
