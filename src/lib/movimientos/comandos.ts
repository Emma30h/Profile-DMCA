// Intérprete de búsquedas de la terminal de actividad: convierte lo que se
// escribe ("semana tipo:pase turno:A") en FiltrosBusqueda. Módulo puro (sin
// servidor ni React) para poder probarlo aparte.

import { TIPO_LABEL, normalizarBusqueda } from "@/lib/personalLabels";
import type { FiltrosBusqueda } from "./tipos";

export const CATEGORIAS = [
  "ALTA", "IMPORTACION", "VALIDACION", "REINTEGRO", "BAJA", "ELIMINACION", "RECHAZO", "PASE", "COMISION",
  "ESTADO", "EDICION", "RANGO", "FOTO", "VINCULACION", "LICENCIA", "MAIL", "TURNO", "COBERTURA", "ASISTENCIA",
  "USUARIO", "SOLICITUD", "CONFIGURACION", "CONSTANCIA", "CURSO", "ORGANIGRAMA", "FERIADO", "CATALOGO", "OTRO",
];

/** Grupos de categorías que se pueden pedir con un solo nombre. */
const GRUPOS_TIPO: Record<string, string[]> = {
  ESTADOS: ["PASE", "BAJA", "COMISION", "REINTEGRO", "VALIDACION", "ESTADO"],
  MOVIMIENTOSDEPERSONAL: ["ALTA", "IMPORTACION", "PASE", "BAJA", "COMISION", "REINTEGRO"],
  INGRESOS: ["ALTA", "IMPORTACION", "REINTEGRO"],
  EGRESOS: ["BAJA", "PASE", "COMISION"],
};

export const TURNOS = ["A", "B", "C", "D", "E", "F", "ADMINISTRATIVO", "FULL TIME", "GUARDIA LARGA", "SUPERIOR DE TURNO", "PERSONAL INGRESANTE"];

const TIPOS_PERSONAL: Record<string, string> = {
  BECARIO: "CIVIL_BECARIO",
  BECARIOS: "CIVIL_BECARIO",
  CIVILBECARIO: "CIVIL_BECARIO",
  CIVILPOLICIAL: "CIVIL_POLICIAL",
  POLICIAL: "CIVIL_POLICIAL",
  SEGURIDAD: "SEGURIDAD",
  TECNICO: "TECNICO",
  TECNICOS: "TECNICO",
};

export type Interpretacion =
  | { ok: true; filtros: FiltrosBusqueda; limite?: number; descripcion: string }
  | { ok: false; error: string };

/** Separa respetando comillas: turno:"guardia larga" y "carpeta médica" quedan enteros. */
export function separar(linea: string): string[] {
  return (linea.match(/[^\s"]+:"[^"]*"?|"[^"]*"?|\S+/g) ?? []).map((t) => t.trim()).filter(Boolean);
}

const sinComillas = (t: string) => t.replace(/^"|"$/g, "");
const clave = (t: string) => normalizarBusqueda(t).toUpperCase().replace(/[\s_-]/g, "");

/** "24/11", "24/11/26", "24/11/2026", "24-11" → "2026-11-24" (o null si no es fecha). */
export function parsearFecha(texto: string, anioActual = new Date().getFullYear()): string | null {
  const m = texto.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?$/);
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  let anio = m[3] ? Number(m[3]) : anioActual;
  if (anio < 100) anio += 2000;
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  if (d.getUTCFullYear() !== anio || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

function resolverTipos(valor: string): string[] | string {
  const tipos = new Set<string>();
  for (const parte of valor.split(",").map(clave).filter(Boolean)) {
    if (GRUPOS_TIPO[parte]) {
      GRUPOS_TIPO[parte].forEach((t) => tipos.add(t));
      continue;
    }
    if (CATEGORIAS.includes(parte)) {
      tipos.add(parte);
      continue;
    }
    // Plurales y prefijos: "licencias" → LICENCIA, "comi" → COMISION.
    const candidatas = CATEGORIAS.filter((c) => parte.startsWith(c) || c.startsWith(parte));
    if (candidatas.length === 1) tipos.add(candidatas[0]);
    else if (candidatas.length > 1)
      return `"${parte.toLowerCase()}" puede ser ${candidatas.map((c) => c.toLowerCase()).join(", ")}. Escribilo más completo.`;
    else return `No conozco el tipo "${parte.toLowerCase()}". Escribí "ayuda tipos" para ver la lista.`;
  }
  return [...tipos];
}

/**
 * Interpreta una búsqueda. `primero` permite arrancar con "ultimos N".
 * Palabras sueltas que no son filtros dan error (para buscar texto, comillas),
 * salvo un número de 7-8 dígitos, que se toma como DNI.
 */
export function interpretar(linea: string): Interpretacion {
  const tokens = separar(linea);
  const f: FiltrosBusqueda = {};
  const partes: string[] = [];
  let limite: number | undefined;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const bajo = normalizarBusqueda(token);

    // ultimos N
    if (bajo === "ultimos") {
      const n = tokens[i + 1] && /^\d+$/.test(tokens[i + 1]) ? Number(tokens[++i]) : 20;
      if (n < 1) return { ok: false, error: "Uso: ultimos N   (ej: ultimos 50)" };
      limite = n;
      continue;
    }

    // Períodos
    if (["hoy", "ayer", "semana", "mes"].includes(bajo)) {
      f.periodo = bajo as FiltrosBusqueda["periodo"];
      partes.push(bajo === "semana" ? "esta semana" : bajo === "mes" ? "este mes" : bajo);
      continue;
    }

    // desde / hasta / el  (con espacio o con dos puntos)
    const fechaMatch = bajo.match(/^(desde|hasta|el|dia):?(.*)$/);
    if (fechaMatch && (fechaMatch[2] || ["desde", "hasta", "el", "dia"].includes(bajo))) {
      const valor = fechaMatch[2] || tokens[++i];
      const iso = valor ? parsearFecha(valor) : null;
      if (!iso) return { ok: false, error: `Fecha inválida en "${fechaMatch[1]}". Usá dd/mm o dd/mm/aaaa (ej: ${fechaMatch[1]} 24/11).` };
      if (fechaMatch[1] === "desde") {
        f.desde = iso;
        partes.push(`desde ${fechaCorta(iso)}`);
      } else if (fechaMatch[1] === "hasta") {
        f.hasta = iso;
        partes.push(`hasta ${fechaCorta(iso)}`);
      } else {
        f.desde = iso;
        f.hasta = iso;
        partes.push(`el ${fechaCorta(iso)}`);
      }
      continue;
    }

    // clave:valor
    const kv = token.match(/^([a-zA-ZáéíóúÁÉÍÓÚñÑ]+):(.*)$/);
    if (kv) {
      const nombre = normalizarBusqueda(kv[1]);
      const valor = sinComillas(kv[2]).trim();
      if (!valor) return { ok: false, error: `Falta el valor después de "${kv[1]}:".` };

      switch (nombre) {
        case "agente":
        case "efectivo":
        case "nombre":
        case "dni":
        case "legajo":
          f.agente = valor;
          partes.push(`efectivo: ${valor}`);
          continue;
        case "turno": {
          const t = normalizarBusqueda(valor).toUpperCase().replace(/_/g, " ");
          if (!TURNOS.includes(t)) return { ok: false, error: `No conozco el turno "${valor}". Turnos: ${TURNOS.join(", ")}.` };
          f.turno = t;
          partes.push(`turno ${t}`);
          continue;
        }
        case "tipopersonal":
        case "personal": {
          const tp = TIPOS_PERSONAL[clave(valor)];
          if (!tp) return { ok: false, error: `No conozco el tipo de personal "${valor}". Opciones: becario, policial, seguridad, tecnico.` };
          f.tipoPersonal = tp;
          partes.push(TIPO_LABEL[tp] ?? tp);
          continue;
        }
        case "tipo": {
          const tipos = resolverTipos(valor);
          if (typeof tipos === "string") return { ok: false, error: tipos };
          f.tipos = [...new Set([...(f.tipos ?? []), ...tipos])];
          partes.push(`tipo ${valor.toLowerCase().replace(/,/g, "/")}`);
          continue;
        }
        case "usuario":
        case "quien":
        case "por":
          f.usuario = valor;
          partes.push(`hecho por ${valor}`);
          continue;
        case "texto":
          f.textos = [...(f.textos ?? []), valor];
          partes.push(`"${valor}"`);
          continue;
        default:
          return { ok: false, error: `No conozco el filtro "${kv[1]}:". Escribí "ayuda filtros" para ver la lista.` };
      }
    }

    // "texto libre"
    if (token.startsWith('"')) {
      const valor = sinComillas(token).trim();
      if (valor) {
        f.textos = [...(f.textos ?? []), valor];
        partes.push(`"${valor}"`);
      }
      continue;
    }

    // DNI suelto
    if (/^\d{7,8}$/.test(token)) {
      f.agente = token;
      partes.push(`DNI ${token}`);
      continue;
    }

    return {
      ok: false,
      error: `No entiendo "${token}". Para buscar un texto usá comillas ("${token}"); para un efectivo, agente:${token}.`,
    };
  }

  return { ok: true, filtros: f, limite, descripcion: partes.join(" · ") };
}
