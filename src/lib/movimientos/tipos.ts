// Tipos compartidos entre el servidor y la terminal de actividad (cliente).

export interface CambioLinea {
  campo: string;
  anterior: string | null;
  nuevo: string | null;
}

export interface LineaMovimiento {
  id: number;
  /** Fecha y hora en Córdoba, ya formateada: "29/11/26 18:42:07". */
  fecha: string;
  fechaISO: string;
  /** Nombre de quien hizo el cambio, o "sistema". */
  usuario: string;
  categoria: string;
  accion: string;
  agente: string | null;
  agenteId: string | null;
  /** Turno y tipo de personal del efectivo al momento del movimiento. */
  agenteTurno: string | null;
  agenteTipoPersonal: string | null;
  resumen: string;
  cantidad: number;
  detalle: {
    cambios?: CambioLinea[];
    motivo?: string;
    registros?: ({ id: string | null; nombre: string } | string | null)[];
    origen?: string;
  } | null;
}

/** Filtros de la terminal (los arma el parser del cliente, los aplica el servidor). */
export interface FiltrosBusqueda {
  periodo?: "hoy" | "ayer" | "semana" | "mes";
  /** "YYYY-MM-DD", inclusive. */
  desde?: string;
  /** "YYYY-MM-DD", inclusive. */
  hasta?: string;
  /** Nombre, apellido o DNI del efectivo (parcial, sin acentos). */
  agente?: string;
  /** Valor de la base: "A", "GUARDIA LARGA", ... */
  turno?: string;
  /** Valor de la base: "CIVIL_BECARIO", "SEGURIDAD", ... */
  tipoPersonal?: string;
  /** Categorías de movimiento: "PASE", "BAJA", ... */
  tipos?: string[];
  /** Quién hizo el cambio ("sistema" = la app sola). */
  usuario?: string;
  /** Textos libres (entre comillas en la terminal). */
  textos?: string[];
}

export interface ResultadoBusqueda {
  lineas: LineaMovimiento[];
  /** Total que cumple los filtros (solo en la primera página). */
  total: number | null;
}
