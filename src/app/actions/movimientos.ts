"use server";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import { normalizarBusqueda } from "@/lib/personalLabels";
import type { FiltrosBusqueda, LineaMovimiento, ResultadoBusqueda } from "@/lib/movimientos/tipos";

const ROLES_ADMIN = ["SUPERADMIN", "ADMIN"];

async function adminActual() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const u = await prisma.usuario.findFirst({
    where: { OR: [{ id: user.id }, { email: user.email! }] },
    select: { rol: true, nombre: true, apellido: true, email: true },
  });
  return u && ROLES_ADMIN.includes(u.rol) ? u : null;
}

export async function esAdminActual(): Promise<boolean> {
  return (await adminActual()) !== null;
}

/**
 * Usuario para la línea de comandos: primer nombre + apellido + rol,
 * ej. "emmanuelheredia.superadmin" (→ "emmanuelheredia.superadmin@dmca:~$").
 * Con dos nombres se usa solo el primero ("Diego Ariel Lorenz" → "diegolorenz").
 */
export async function obtenerPromptTerminal(): Promise<string> {
  const u = await adminActual();
  if (!u) throw new Error("Sin permiso");
  const limpio = (t: string | null | undefined) => normalizarBusqueda(t ?? "").replace(/[^a-z0-9]/g, "");
  const primerNombre = (u.nombre ?? "").trim().split(/\s+/)[0];
  const usuario =
    (limpio(primerNombre) + limpio(u.apellido)) || limpio(u.email.split("@")[0]) || "usuario";
  return `${usuario}.${u.rol === "SUPERADMIN" ? "superadmin" : "admin"}`;
}

// ─── Fechas (siempre en hora de Córdoba, UTC-3 sin horario de verano) ───────

const formatoFecha = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Cordoba",
  day: "2-digit",
  month: "2-digit",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function fechaCordoba(d: Date): string {
  // "29/11/26, 18:42:07" → "29/11/26 18:42:07"
  const texto = formatoFecha.format(d).replace(",", "");
  // Cambios de estado con fecha efectiva cargada a mano (sin hora real): se
  // guardan a la medianoche exacta de Córdoba y se muestran sin hora.
  if (d.getUTCHours() === 3 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) {
    return `${texto.slice(0, 8)} --:--:--`;
  }
  return texto;
}

/** "YYYY-MM-DD" de hoy en Córdoba. */
function hoyISO(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Cordoba",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Medianoche (inicio del día) de una fecha "YYYY-MM-DD" en Córdoba. */
const inicioDia = (iso: string) => new Date(`${iso}T00:00:00-03:00`);

function sumarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Rango [desde, hasta) en fechas "YYYY-MM-DD" (hasta exclusivo). */
function rangoDeFechas(f: FiltrosBusqueda): { desde?: string; hasta?: string } {
  const hoy = hoyISO();
  let desde: string | undefined;
  let hasta: string | undefined;
  switch (f.periodo) {
    case "hoy":
      desde = hoy;
      break;
    case "ayer":
      desde = sumarDias(hoy, -1);
      hasta = hoy;
      break;
    case "semana": {
      // La semana arranca el lunes.
      const diaSemana = new Date(`${hoy}T12:00:00Z`).getUTCDay(); // 0 = domingo
      desde = sumarDias(hoy, -((diaSemana + 6) % 7));
      break;
    }
    case "mes":
      desde = `${hoy.slice(0, 8)}01`;
      break;
  }
  if (f.desde) desde = f.desde;
  if (f.hasta) hasta = sumarDias(f.hasta, 1); // "hasta 15/11" incluye el 15
  return { desde, hasta };
}

// ─── Consultas ──────────────────────────────────────────────────────────────

type FilaMovimiento = Awaited<ReturnType<typeof prisma.movimiento.findMany>>[number];

function aLinea(m: FilaMovimiento): LineaMovimiento {
  return {
    id: m.id,
    fecha: fechaCordoba(m.createdAt),
    fechaISO: m.createdAt.toISOString(),
    usuario: m.usuarioNombre ?? "sistema",
    categoria: m.categoria,
    accion: m.accion,
    agente: m.agenteNombre,
    agenteId: m.agenteId,
    agenteTurno: m.agenteTurno,
    agenteTipoPersonal: m.agenteTipoPersonal,
    resumen: m.resumen,
    cantidad: m.cantidad,
    detalle: (m.detalle ?? null) as LineaMovimiento["detalle"],
  };
}

function condiciones(f: FiltrosBusqueda): Prisma.MovimientoWhereInput {
  const y: Prisma.MovimientoWhereInput[] = [];

  const { desde, hasta } = rangoDeFechas(f);
  if (desde || hasta) {
    y.push({ createdAt: { ...(desde ? { gte: inicioDia(desde) } : {}), ...(hasta ? { lt: inicioDia(hasta) } : {}) } });
  }

  // Efectivo: por nombre, apellido o DNI, en cualquier orden y parcial.
  if (f.agente) {
    for (const palabra of normalizarBusqueda(f.agente).split(/\s+/).filter(Boolean)) {
      y.push({ agenteBusqueda: { contains: palabra } });
    }
  }
  if (f.turno) y.push({ agenteTurno: { equals: f.turno, mode: "insensitive" } });
  if (f.tipoPersonal) y.push({ agenteTipoPersonal: f.tipoPersonal });
  if (f.tipos?.length) y.push({ categoria: { in: f.tipos } });

  if (f.usuario) {
    if (normalizarBusqueda(f.usuario) === "sistema") y.push({ usuarioNombre: null });
    else {
      for (const palabra of f.usuario.split(/\s+/).filter(Boolean)) {
        y.push({ usuarioNombre: { contains: palabra, mode: "insensitive" } });
      }
    }
  }

  for (const texto of f.textos ?? []) {
    const t = normalizarBusqueda(texto).trim();
    if (t) y.push({ textoBusqueda: { contains: t } });
  }

  return y.length ? { AND: y } : {};
}

/**
 * Búsqueda con filtros combinables, del más nuevo al más viejo. `antesDeId`
 * pagina hacia atrás (comando "mas"); el total solo se cuenta en la primera
 * página.
 */
export async function buscarMovimientos(
  filtros: FiltrosBusqueda,
  pagina: { antesDeId?: number; limite?: number } = {}
): Promise<ResultadoBusqueda> {
  if (!(await esAdminActual())) throw new Error("Sin permiso");

  const limite = Math.min(Math.max(pagina.limite ?? 50, 1), 500);
  const donde = condiciones(filtros);
  const [filas, total] = await Promise.all([
    prisma.movimiento.findMany({
      where: pagina.antesDeId ? { AND: [donde, { id: { lt: pagina.antesDeId } }] } : donde,
      orderBy: { id: "desc" },
      take: limite,
    }),
    pagina.antesDeId ? Promise.resolve(null) : prisma.movimiento.count({ where: donde }),
  ]);
  return { lineas: filas.map(aLinea), total };
}

/** Un movimiento puntual (comando "detalle N"), esté o no en pantalla. */
export async function obtenerMovimiento(id: number): Promise<LineaMovimiento | null> {
  if (!(await esAdminActual())) throw new Error("Sin permiso");
  const m = await prisma.movimiento.findUnique({ where: { id } });
  return m ? aLinea(m) : null;
}

/** Datos para el mensaje de bienvenida de la terminal. */
export async function obtenerResumenRegistro(): Promise<{ total: number; hoy: number; ultimo: string | null }> {
  if (!(await esAdminActual())) throw new Error("Sin permiso");
  const [total, hoy, ultimo] = await Promise.all([
    prisma.movimiento.count(),
    prisma.movimiento.count({ where: { createdAt: { gte: inicioDia(hoyISO()) } } }),
    prisma.movimiento.findFirst({ orderBy: { id: "desc" }, select: { createdAt: true } }),
  ]);
  return { total, hoy, ultimo: ultimo ? fechaCordoba(ultimo.createdAt) : null };
}
