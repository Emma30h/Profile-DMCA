// Registro automático de actividad: extensión del cliente de Prisma que
// anota en la tabla `movimientos` cada alta, edición o baja de datos hecha
// desde cualquier parte de la app, sin tener que tocar cada acción.
//
// Cómo funciona, por cada escritura (create/update/upsert/delete/*Many):
//   1. Antes de ejecutarla lee el registro tal como está (para el "antes").
//   2. La ejecuta normalmente.
//   3. Arma la línea legible (describir.ts) y la guarda.
// Si cualquier parte del registro falla, se loguea en consola y se sigue: el
// registro NUNCA debe hacer fallar la operación real.
//
// Limitación conocida: si la escritura era parte de un $transaction que
// después se revierte, la línea puede quedar igual (se escribe por fuera de
// la transacción). En esta app las transacciones son en lote y fallan antes
// de devolver, así que en la práctica no pasa.

import { AsyncLocalStorage } from "node:async_hooks";
import type { PrismaClient } from "@prisma/client";
import { ESTADO_LABEL, ORIGEN_LABEL, SEXO_LABEL, TIPO_LABEL, normalizarBusqueda } from "@/lib/personalLabels";
import { TIPO_LICENCIA_LABELS } from "@/types";
import { describir, describirMasivo, etiquetaCampo, nombreModelo, type Accion, type Cambio } from "./describir";

// Modelos que NO se registran: ruido técnico o tablas que ya quedan
// reflejadas en otra línea (HistorialEstado/HistorialRango acompañan al
// cambio del legajo, que es el que se muestra).
const EXCLUIDOS = new Set([
  "Movimiento",
  "Notificacion",
  "ResetToken",
  "ConfirmacionEliminarUsuario",
  "AuditLog",
  "HistorialEstado",
  "HistorialRango",
]);

const ESCRITURAS = new Set(["create", "update", "upsert", "delete", "createMany", "updateMany", "deleteMany"]);

const IGNORAR_SIEMPRE = new Set(["id", "createdAt", "updatedAt"]);
const IGNORAR_POR_MODELO: Record<string, Set<string>> = {
  Usuario: new Set(["intentosCuil"]), // intentos fallidos de vincular por CUIL
  EnvioCarpetaMedica: new Set(["certificadoPath", "certificadoExpiraEn"]), // limpieza automática del certificado
};

type Fila = Record<string, unknown>;
type Delegado = {
  findUnique: (a: unknown) => Promise<Fila | null>;
  findFirst: (a: unknown) => Promise<Fila | null>;
  findMany: (a: unknown) => Promise<Fila[]>;
};

interface UsuarioMov {
  id: string;
  nombre: string;
}

interface Lote {
  modelo: string;
  categoria: string;
  verbo: string; // "Importó"
  usuario: UsuarioMov | null;
  items: { id: string | null; nombre: string; foto: FotoAgente | null }[];
}

const lotes = new AsyncLocalStorage<Lote>();
let base: PrismaClient | null = null;

const delegado = (modelo: string): Delegado =>
  (base as unknown as Record<string, Delegado>)[modelo.charAt(0).toLowerCase() + modelo.slice(1)];

// ─── Quién hizo el cambio ───────────────────────────────────────────────────

const cacheUsuarios = new Map<string, { valor: UsuarioMov | null; hasta: number }>();

async function usuarioActual(): Promise<UsuarioMov | null> {
  const lote = lotes.getStore();
  if (lote) return lote.usuario;
  if (!base) return null;
  try {
    // Import dinámico: fuera de un request de Next (scripts, seed) no hay
    // cookies y esto tira; en ese caso el cambio queda como "sistema".
    const { createClient } = await import("@/lib/supabase/server");
    const supabase = await createClient();
    const auth = supabase.auth as unknown as {
      getClaims?: () => Promise<{ data: { claims?: { sub?: string; email?: string } } | null }>;
      getUser: () => Promise<{ data: { user: { id: string; email?: string } | null } }>;
    };
    let sub: string | undefined;
    let email: string | undefined;
    if (typeof auth.getClaims === "function") {
      const { data } = await auth.getClaims();
      sub = data?.claims?.sub;
      email = data?.claims?.email;
    } else {
      const { data } = await auth.getUser();
      sub = data.user?.id;
      email = data.user?.email;
    }
    if (!sub) return null;

    const cacheado = cacheUsuarios.get(sub);
    if (cacheado && cacheado.hasta > Date.now()) return cacheado.valor;

    const u = await base.usuario.findFirst({
      where: { OR: [{ id: sub }, ...(email ? [{ email }] : [])] },
      select: { id: true, nombre: true, apellido: true, email: true },
    });
    const valor = u
      ? { id: u.id, nombre: [u.nombre, u.apellido].filter(Boolean).join(" ") || u.email }
      : { id: sub, nombre: email ?? sub };
    cacheUsuarios.set(sub, { valor, hasta: Date.now() + 5 * 60_000 });
    return valor;
  } catch {
    return null;
  }
}

// ─── Datos del cambio ───────────────────────────────────────────────────────

function esObjetoPlano(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && Object.getPrototypeOf(v) === Object.prototype;
}

/** Pasa `args.data` de Prisma a { campo: valor } plano (connect → xxxId, { set } → valor). */
function normalizar(data: unknown): Fila {
  const out: Fila = {};
  if (!esObjetoPlano(data)) return out;
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (esObjetoPlano(v)) {
      if ("set" in v) out[k] = v.set;
      else if ("connect" in v && esObjetoPlano(v.connect) && "id" in v.connect) out[`${k}Id`] = v.connect.id;
      else if ("disconnect" in v && v.disconnect) out[`${k}Id`] = null;
      // increment/decrement y escrituras anidadas: se omiten
      continue;
    }
    if (Array.isArray(v)) continue;
    out[k] = v;
  }
  return out;
}

const comparable = (v: unknown): string | null =>
  v === null || v === undefined || v === "" ? null : v instanceof Date ? v.toISOString() : String(v);

function ignorado(modelo: string, clave: string): boolean {
  return IGNORAR_SIEMPRE.has(clave) || (IGNORAR_POR_MODELO[modelo]?.has(clave) ?? false);
}

// ─── Formato de valores ─────────────────────────────────────────────────────

function fechaTexto(d: Date): string {
  const esFechaSola = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
  if (esFechaSola) {
    return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
  }
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Cordoba",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(d) + " Hs";
}

async function nombreAgente(id: string): Promise<string | null> {
  const a = await base!.agente.findUnique({ where: { id }, select: { apellidos: true, nombres: true } });
  return a ? `${a.apellidos.toUpperCase()}, ${a.nombres}` : null;
}

const CAMPOS_AGENTE = new Set(["agenteId", "superiorTurnoId", "superiorDiurnoId", "jefeFinDeId"]);

async function formatear(modelo: string, clave: string, v: unknown): Promise<string | null> {
  if (v === null || v === undefined || v === "") return null;
  try {
    if (typeof v === "string") {
      if (clave === "rangoId") return (await base!.rango.findUnique({ where: { id: v }, select: { nombre: true } }))?.nombre ?? v;
      if (clave === "sectorId" || clave === "padreId")
        return (await base!.sector.findUnique({ where: { id: v }, select: { nombre: true } }))?.nombre ?? v;
      if (clave === "turnoId") return (await base!.turno.findUnique({ where: { id: v }, select: { nombre: true } }))?.nombre ?? v;
      if (clave === "usuarioId")
        return (await base!.usuario.findUnique({ where: { id: v }, select: { email: true } }))?.email ?? v;
      if (CAMPOS_AGENTE.has(clave)) return (await nombreAgente(v)) ?? v;
    }
  } catch {
    /* si la búsqueda falla se muestra el valor crudo */
  }
  if (modelo === "Agente" && clave === "estado") return ESTADO_LABEL[String(v)] ?? String(v);
  if (clave === "tipoPersonal") return TIPO_LABEL[String(v)] ?? String(v);
  if (clave === "origenInstitucional") return ORIGEN_LABEL[String(v)] ?? String(v);
  if (clave === "sexo") return SEXO_LABEL[String(v)] ?? String(v);
  if (modelo === "Licencia" && clave === "tipo") return TIPO_LICENCIA_LABELS[String(v)] ?? String(v);
  if (clave === "grupoTurno") return v === 1 ? "Turno I (A·C·E)" : v === 2 ? "Turno II (B·D·F)" : String(v);
  if (v instanceof Date) return fechaTexto(v);
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (typeof v === "object") return JSON.stringify(v).slice(0, 300);
  const texto = String(v);
  return texto.length > 300 ? `${texto.slice(0, 299)}…` : texto;
}

async function cambiosEdicion(modelo: string, antes: Fila, datos: Fila): Promise<Cambio[]> {
  const cambios: Cambio[] = [];
  for (const [clave, nuevo] of Object.entries(datos)) {
    if (ignorado(modelo, clave)) continue;
    if (comparable(antes[clave]) === comparable(nuevo)) continue;
    cambios.push({
      clave,
      campo: etiquetaCampo(modelo, clave),
      anterior: await formatear(modelo, clave, antes[clave]),
      nuevo: await formatear(modelo, clave, nuevo),
    });
  }
  return cambios;
}

async function camposCargados(modelo: string, datos: Fila): Promise<Cambio[]> {
  const cambios: Cambio[] = [];
  for (const [clave, valor] of Object.entries(datos)) {
    if (ignorado(modelo, clave) || clave === "agenteId") continue;
    const nuevo = await formatear(modelo, clave, valor);
    if (nuevo !== null) cambios.push({ clave, campo: etiquetaCampo(modelo, clave), anterior: null, nuevo });
  }
  return cambios;
}

/** Datos del efectivo al momento del movimiento (columna de la terminal + filtros). */
interface FotoAgente {
  id: string;
  nombre: string | null;
  turno: string | null;
  tipoPersonal: string | null;
  busqueda: string | null; // "apellidos nombres dni" normalizado
}

const dniDeCuil = (cuil: unknown) => String(cuil ?? "").replace(/\D/g, "").slice(2, 10);

async function fotoAgente(id: string, reg?: Fila): Promise<FotoAgente> {
  // Para el propio legajo se usa el registro ya cambiado (reg); si falta algo
  // (o es otro modelo) se completa con lo que hay hoy en la base.
  let datos: Fila = reg ?? {};
  if (!datos.apellidos || !datos.nombres || !("turno" in datos) || !datos.tipoPersonal || !datos.cuil) {
    const a = await base!.agente.findUnique({
      where: { id },
      select: { apellidos: true, nombres: true, cuil: true, turno: true, tipoPersonal: true },
    });
    datos = { ...(a ?? {}), ...Object.fromEntries(Object.entries(datos).filter(([, v]) => v !== undefined)) };
  }
  const apellidos = datos.apellidos ? String(datos.apellidos) : "";
  const nombres = datos.nombres ? String(datos.nombres) : "";
  return {
    id,
    nombre: apellidos ? `${apellidos.toUpperCase()}, ${nombres}` : null,
    turno: datos.turno ? String(datos.turno) : null,
    tipoPersonal: datos.tipoPersonal ? String(datos.tipoPersonal) : null,
    busqueda: apellidos ? normalizarBusqueda(`${apellidos} ${nombres} ${dniDeCuil(datos.cuil)}`.trim()) : null,
  };
}

/** Legajo al que pertenece el registro (para la columna de la terminal). */
async function agenteDe(modelo: string, reg: Fila): Promise<FotoAgente | null> {
  try {
    if (modelo === "Agente") {
      return reg.id ? await fotoAgente(String(reg.id), reg) : null;
    }
    let agenteId = reg.agenteId ? String(reg.agenteId) : null;
    if (!agenteId && modelo === "UsoLicenciaPendiente" && reg.licenciaPendienteId) {
      const p = await base!.licenciaPendiente.findUnique({ where: { id: String(reg.licenciaPendienteId) }, select: { agenteId: true } });
      agenteId = p?.agenteId ?? null;
    }
    if (!agenteId && modelo === "EnvioCarpetaMedica" && reg.licenciaId) {
      const l = await base!.licencia.findUnique({ where: { id: String(reg.licenciaId) }, select: { agenteId: true } });
      agenteId = l?.agenteId ?? null;
    }
    if (!agenteId && modelo === "SolicitudEdicion" && reg.usuarioId) {
      const a = await base!.agente.findUnique({ where: { usuarioId: String(reg.usuarioId) }, select: { id: true } });
      agenteId = a?.id ?? null;
    }
    return agenteId ? await fotoAgente(agenteId) : null;
  } catch {
    return null;
  }
}

async function usuarioObjetivo(modelo: string, reg: Fila): Promise<string | null> {
  if (!modelo.startsWith("Solicitud") || !reg.usuarioId) return null;
  try {
    const u = await base!.usuario.findUnique({
      where: { id: String(reg.usuarioId) },
      select: { nombre: true, apellido: true, email: true },
    });
    return u ? [u.nombre, u.apellido].filter(Boolean).join(" ") || u.email : null;
  } catch {
    return null;
  }
}

/** Motivo de un cambio de estado: lo guarda estado.ts en historial_estados, en la misma transacción. */
async function motivoEstado(agenteId: string, anterior: unknown, nuevo: unknown): Promise<string | null> {
  try {
    const h = await base!.historialEstado.findFirst({
      where: { agenteId, estadoAnterior: String(anterior), estadoNuevo: String(nuevo) },
      orderBy: { createdAt: "desc" },
      select: { motivo: true },
    });
    return h?.motivo ?? null;
  } catch {
    return null;
  }
}

// ─── Escritura de la línea ──────────────────────────────────────────────────

async function guardar(data: {
  usuario: UsuarioMov | null;
  categoria: string;
  accion: Accion;
  modelo: string;
  registroId: string | null;
  agente: FotoAgente | null;
  resumen: string;
  detalle: unknown;
  cantidad?: number;
  /** Texto extra para la búsqueda libre (ej. nombres de una importación). */
  textoExtra?: string;
}) {
  const textoBusqueda = normalizarBusqueda(
    [
      data.resumen,
      data.usuario?.nombre ?? "sistema",
      data.agente?.nombre,
      data.agente?.busqueda,
      data.categoria,
      data.textoExtra,
      data.detalle ? JSON.stringify(data.detalle) : "",
    ]
      .filter(Boolean)
      .join(" ")
  ).slice(0, 8000);

  await base!.movimiento.create({
    data: {
      usuarioId: data.usuario?.id ?? null,
      usuarioNombre: data.usuario?.nombre ?? null,
      categoria: data.categoria,
      accion: data.accion,
      modelo: data.modelo,
      registroId: data.registroId,
      agenteId: data.agente?.id ?? null,
      agenteNombre: data.agente?.nombre ?? null,
      agenteTurno: data.agente?.turno ?? null,
      agenteTipoPersonal: data.agente?.tipoPersonal ?? null,
      agenteBusqueda: data.agente?.busqueda ?? null,
      textoBusqueda,
      resumen: data.resumen.slice(0, 500),
      detalle: (data.detalle ?? undefined) as never,
      cantidad: data.cantidad ?? 1,
    },
  });
}

async function registrarUno(modelo: string, accion: Accion, antes: Fila | null, datos: Fila, resultado: unknown) {
  const res = esObjetoPlano(resultado) ? resultado : {};
  const reg: Fila = accion === "BORRAR" ? { ...(antes ?? res) } : { ...(antes ?? {}), ...res, ...datos };

  const cambios =
    accion === "EDITAR" ? await cambiosEdicion(modelo, antes ?? {}, datos)
    : accion === "CREAR" ? await camposCargados(modelo, datos)
    : await camposCargados(modelo, antes ?? {});
  if (accion === "EDITAR" && cambios.length === 0) return; // no cambió nada real

  // Importación en curso: los legajos se juntan en una sola línea al final.
  const lote = lotes.getStore();
  if (lote && accion === "CREAR" && modelo === lote.modelo) {
    const ag = await agenteDe(modelo, reg);
    lote.items.push({ id: ag?.id ?? (reg.id ? String(reg.id) : null), nombre: ag?.nombre ?? "—", foto: ag });
    return;
  }

  const agente = await agenteDe(modelo, reg);
  const motivo =
    modelo === "Agente" && accion === "EDITAR" && "estado" in datos && agente && antes
      ? await motivoEstado(agente.id, antes.estado, datos.estado)
      : null;

  const { categoria, resumen } = describir(modelo, accion, {
    reg,
    cambios,
    usuarioObjetivo: await usuarioObjetivo(modelo, reg),
    motivo,
  });

  await guardar({
    usuario: await usuarioActual(),
    categoria,
    accion,
    modelo,
    registroId: reg.id ? String(reg.id) : reg.clave ? String(reg.clave) : null,
    agente,
    resumen,
    detalle: { cambios, ...(motivo ? { motivo } : {}) },
  });
}

async function registrarMasivo(modelo: string, accion: Accion, filas: Fila[], datos: Fila, cantidad: number) {
  if (cantidad <= 0) return;
  const cambios: Cambio[] = [];
  for (const [clave, valor] of Object.entries(datos)) {
    if (ignorado(modelo, clave)) continue;
    cambios.push({ clave, campo: etiquetaCampo(modelo, clave), anterior: null, nuevo: await formatear(modelo, clave, valor) });
  }
  const { categoria, resumen } = describirMasivo(modelo, accion, cantidad, cambios);
  await guardar({
    usuario: await usuarioActual(),
    categoria,
    accion,
    modelo,
    registroId: null,
    agente: null,
    resumen,
    detalle: { cambios, registros: filas.slice(0, 200).map((f) => f.id ?? null) },
    cantidad,
  });
}

// ─── Extensión ──────────────────────────────────────────────────────────────

async function leerAntes(modelo: string, operacion: string, args: Record<string, unknown>): Promise<Fila[]> {
  const d = delegado(modelo);
  if (!d) return [];
  if (operacion === "update" || operacion === "delete" || operacion === "upsert") {
    const fila = await d.findUnique({ where: args.where });
    return fila ? [fila] : [];
  }
  if (operacion === "updateMany" || operacion === "deleteMany") {
    return d.findMany({ where: args.where, take: 1000 });
  }
  return [];
}

async function registrar(modelo: string, operacion: string, args: Record<string, unknown>, antes: Fila[], resultado: unknown) {
  const cantidadDe = (r: unknown) => (esObjetoPlano(r) && typeof r.count === "number" ? r.count : 0);

  switch (operacion) {
    case "create":
      return registrarUno(modelo, "CREAR", null, normalizar(args.data), resultado);
    case "update":
      return registrarUno(modelo, "EDITAR", antes[0] ?? null, normalizar(args.data), resultado);
    case "upsert":
      return antes[0]
        ? registrarUno(modelo, "EDITAR", antes[0], normalizar(args.update), resultado)
        : registrarUno(modelo, "CREAR", null, normalizar(args.create), resultado);
    case "delete":
      return registrarUno(modelo, "BORRAR", antes[0] ?? null, {}, resultado);
    case "updateMany":
      return antes.length === 1 && cantidadDe(resultado) === 1
        ? registrarUno(modelo, "EDITAR", antes[0], normalizar(args.data), null)
        : registrarMasivo(modelo, "EDITAR", antes, normalizar(args.data), cantidadDe(resultado));
    case "deleteMany":
      return antes.length === 1 && cantidadDe(resultado) === 1
        ? registrarUno(modelo, "BORRAR", antes[0], {}, null)
        : registrarMasivo(modelo, "BORRAR", antes, {}, cantidadDe(resultado));
    case "createMany": {
      const filas = Array.isArray(args.data) ? (args.data as Fila[]) : [args.data as Fila];
      return filas.length === 1
        ? registrarUno(modelo, "CREAR", null, normalizar(filas[0]), null)
        : registrarMasivo(modelo, "CREAR", [], {}, cantidadDe(resultado));
    }
  }
}

export function conRegistroDeActividad(cliente: PrismaClient) {
  base = cliente;
  return cliente.$extends({
    name: "registro-de-actividad",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!ESCRITURAS.has(operation) || EXCLUIDOS.has(model)) return query(args);

          const a = (args ?? {}) as Record<string, unknown>;
          let antes: Fila[] = [];
          try {
            antes = await leerAntes(model, operation, a);
          } catch (e) {
            console.error("[movimientos] no se pudo leer el estado previo", model, operation, e);
          }

          const resultado = await query(args);

          try {
            await registrar(model, operation, a, antes, resultado);
          } catch (e) {
            console.error("[movimientos] no se pudo registrar", model, operation, e);
          }
          return resultado;
        },
      },
    },
  });
}

/**
 * Agrupa las altas de `modelo` hechas dentro de `fn` en UNA sola línea
 * (ej. importar 12 legajos → "Importó 12 legajos"). El resto de los cambios
 * hechos adentro se registra normal.
 */
export async function enLote<T>(
  opciones: { modelo: string; categoria: string; verbo: string },
  fn: () => Promise<T>
): Promise<T> {
  const lote: Lote = { ...opciones, usuario: await usuarioActual(), items: [] };
  try {
    return await lotes.run(lote, fn);
  } finally {
    if (lote.items.length > 0 && base) {
      const n = lote.items.length;
      try {
        await guardar({
          usuario: lote.usuario,
          categoria: lote.categoria,
          accion: "CREAR",
          modelo: lote.modelo,
          registroId: null,
          agente: n === 1 ? lote.items[0].foto : null,
          resumen: `${lote.verbo} ${n} ${nombreModelo(lote.modelo, n)}`,
          detalle: { registros: lote.items.map(({ id, nombre }) => ({ id, nombre })) },
          cantidad: n,
          textoExtra: lote.items.map((i) => i.foto?.busqueda ?? i.nombre).join(" "),
        });
      } catch (e) {
        console.error("[movimientos] no se pudo registrar el lote", e);
      }
    }
  }
}
