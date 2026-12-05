/**
 * Constantes de negócio da frota e parâmetros operacionais do FleetMonitor.
 */

/** Intervalo padrão recomendado para troca preventiva de óleo de motor (em km) */
export const PREVENTIVE_OIL_CHANGE_INTERVAL_KM = 10_000;

/** Vida útil média estimada para pneus de frota rodoviária/urbana (em km) */
export const TIRE_DEFAULT_LIFESPAN_KM = 60_000;

/** Limite mínimo de profundidade de sulco de pneu para segurança (em mm) */
export const TIRE_MIN_TREAD_DEPTH_MM = 1.6;

/** Profundidade de sulco de pneu com alerta preventivo (em mm) */
export const TIRE_WARNING_TREAD_DEPTH_MM = 3.0;

/** Dias de antecedência para alerta amarelo em manutenções preventivas */
export const PREVENTIVE_WARNING_DAYS = 7;
