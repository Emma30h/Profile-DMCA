// Integración de solo lectura con la app hermana "Calendario Garden" (otro
// proyecto, otra base de datos — se consume vía HTTP, no hay conexión directa
// a su Postgres). Endpoint público sin autenticación:
//   GET /api/efemerides/current?month=M&year=Y -> efemérides cargadas desde el PDF
// Si la otra app está caída o CALENDARIO_GARDEN_URL no está configurada, se
// devuelve una lista vacía en silencio: esto es contenido informativo, nunca
// debe romper el dashboard de este sistema.
//
// Los cumpleaños de personal ("Cumpleaños de personal del Garden" en el
// sidebar) NO salen de acá — salen de los legajos propios de esta app, ver
// src/lib/cumpleanosPersonal.ts.

import { hoyCordoba } from "./semanaCordoba";

export type TipoEfemeride = "cumpleanos" | "aniversario" | "dia" | "otro";

export interface EfemerideHoy {
  id: string;
  titulo: string;
  tipo: TipoEfemeride;
}

interface EfemerideApiEvent {
  id: string;
  title: string;
  type: string;
  day: number;
}

// El Calendario (Railway) tarda 1-5 s en responder aun despierto, y más si
// Railway lo tiene dormido. Con 5 s de espera, a veces no llegaba y el panel
// mostraba "Sin novedades hoy" aunque hubiera efemérides. El aside vive bajo
// su propio <Suspense>, así que esperar más no frena el resto del dashboard.
const TIMEOUT_MS = 10000;

// Caché en memoria de la respuesta del MES (no del día): el filtro por el día
// de hoy se hace después, en cada pedido, así que pasada la medianoche nunca
// se muestra la efeméride de ayer. Las efemérides se cargan una vez por mes
// desde un PDF, así que 10 min de vigencia alcanza de sobra.
const CACHE_TTL_MS = 10 * 60 * 1000;
const cacheMes = new Map<string, { eventos: EfemerideApiEvent[]; guardado: number }>();

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function eventosDelMes(baseUrl: string, mes: number, anio: number): Promise<EfemerideApiEvent[]> {
  const clave = `${anio}-${mes}`;
  const enCache = cacheMes.get(clave);
  if (enCache && Date.now() - enCache.guardado < CACHE_TTL_MS) return enCache.eventos;

  const api = await fetchJson<{ data: { events: EfemerideApiEvent[] } | null }>(
    `${baseUrl}/api/efemerides/current?month=${mes}&year=${anio}`
  );
  const eventos = api?.data?.events;
  if (eventos) {
    cacheMes.set(clave, { eventos, guardado: Date.now() });
    return eventos;
  }
  // Si el Calendario no respondió, se usa la última respuesta buena (aunque
  // esté vencida) antes que mostrar el panel vacío.
  return enCache?.eventos ?? [];
}

export async function obtenerEfemeridesHoy(): Promise<EfemerideHoy[]> {
  const baseUrl = process.env.CALENDARIO_GARDEN_URL;
  if (!baseUrl) return [];

  // hoyCordoba() en vez de new Date(): el servidor puede correr en UTC (ej.
  // Vercel), y a la tarde/noche en Córdoba (UTC-3) new Date().getDate() ya
  // reporta el día siguiente — mostraría la efeméride de mañana en vez de
  // la de hoy.
  const hoy = hoyCordoba();
  const mes = hoy.getUTCMonth() + 1;
  const dia = hoy.getUTCDate();
  const anio = hoy.getUTCFullYear();

  const efemerides: EfemerideHoy[] = [];
  for (const e of await eventosDelMes(baseUrl, mes, anio)) {
    if (e.day !== dia || e.type === "sin_novedad") continue;
    efemerides.push({
      id: e.id,
      titulo: e.title,
      tipo: e.type === "cumpleanos" || e.type === "aniversario" || e.type === "dia" ? e.type : "otro",
    });
  }

  return efemerides;
}
