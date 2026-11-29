// Traduce un cambio de datos (modelo de Prisma + qué cambió) a una línea
// legible para la terminal de actividad. Módulo puro: no consulta la base —
// los valores ya llegan formateados desde registro.ts (fechas, nombres de
// rango/sector/agente resueltos, etc.).

import { CAMPOS_NOMINA_META, ESTADO_LABEL } from "@/lib/personalLabels";
import { TIPO_LICENCIA_LABELS } from "@/types";

export type Accion = "CREAR" | "EDITAR" | "BORRAR";

export interface Cambio {
  clave: string; // nombre del campo en Prisma
  campo: string; // etiqueta legible
  anterior: string | null;
  nuevo: string | null;
}

export interface Descripcion {
  categoria: string;
  resumen: string;
}

export interface ContextoDescripcion {
  /** Registro crudo: datos nuevos (CREAR), antes+después (EDITAR) o lo borrado (BORRAR). */
  reg: Record<string, unknown>;
  /** Solo los campos que cambiaron (EDITAR) o que se cargaron (CREAR), ya formateados. */
  cambios: Cambio[];
  /** Nombre del usuario sobre el que se actúa (solicitudes, usuarios). */
  usuarioObjetivo?: string | null;
  /** Motivo asociado (cambios de estado: sale de historial_estados). */
  motivo?: string | null;
}

// ─── Etiquetas ──────────────────────────────────────────────────────────────

const ETIQUETAS_AGENTE: Record<string, string> = {
  ...Object.fromEntries(CAMPOS_NOMINA_META.map((c) => [c.id, c.label])),
  rangoId: "Jerarquía / rango",
  sectorId: "Sector / dependencia",
  usuarioId: "Usuario vinculado",
  fotoUrl: "Foto",
  comisionDestino: "Destino de comisión",
  sexoPersonalizado: "Sexo (detalle)",
};

const ETIQUETAS_GENERALES: Record<string, string> = {
  fecha: "Fecha",
  fechaInicio: "Desde",
  fechaFin: "Hasta",
  fechaDesde: "Desde",
  fechaHasta: "Hasta",
  diasHabiles: "Días hábiles",
  cantidadDias: "Días",
  estado: "Estado",
  tipo: "Tipo",
  motivo: "Motivo",
  motivoRechazo: "Motivo de rechazo",
  observacion: "Observación",
  descripcion: "Descripción",
  nombre: "Nombre",
  apellido: "Apellido",
  email: "Email",
  rol: "Rol",
  activo: "Activo",
  jerarquia: "Jerarquía",
  tipoPersonal: "Tipo de personal",
  texto: "Texto",
  lugar: "Lugar",
  zona: "Zona",
  telefono: "Teléfono",
  horarioDesde: "Horario desde",
  horarioHasta: "Horario hasta",
  horaInicio: "Hora de inicio",
  horaFin: "Hora de fin",
  grupoTurno: "Turno en servicio",
  superiorTurnoId: "Superior de turno nocturno",
  superiorTurnoManual: "Superior de turno nocturno",
  superiorDiurnoId: "Superior de turno diurno",
  superiorDiurnoManual: "Superior de turno diurno",
  jefeFinDeId: "Jefe de fin de semana",
  jefeFinDeManual: "Jefe de fin de semana",
  agenteId: "Agente",
  nombreManual: "Nombre",
  etiqueta: "Puesto",
  orden: "Orden",
  rangoLibre: "Rango",
  nombreLibre: "Nombre",
  licencia: "De licencia",
  destinatario: "Destinatario",
  diagnostico: "Diagnóstico",
  doctor: "Médico",
  matricula: "Matrícula",
  reposo: "Reposo",
  aplica: "Descuenta días hábiles",
  valor: "Valor",
  referencia: "Referencia",
  anio: "Año",
  unidad: "Unidad",
  permisoHasta: "Permiso hasta",
  aprobadoPor: "Aprobado por",
  turnoId: "Turno",
  sectorId: "Sector",
  padreId: "Sector superior",
};

export function etiquetaCampo(modelo: string, clave: string): string {
  if (modelo === "Agente" && ETIQUETAS_AGENTE[clave]) return ETIQUETAS_AGENTE[clave];
  if (ETIQUETAS_GENERALES[clave]) return ETIQUETAS_GENERALES[clave];
  // camelCase → "Camel case"
  const texto = clave.replace(/Id$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

const MODELOS: Record<string, [singular: string, plural: string]> = {
  Agente: ["legajo", "legajos"],
  Licencia: ["licencia", "licencias"],
  LicenciaPendiente: ["licencia pendiente", "licencias pendientes"],
  UsoLicenciaPendiente: ["uso de licencia pendiente", "usos de licencia pendiente"],
  EnvioCarpetaMedica: ["envío de carpeta médica", "envíos de carpeta médica"],
  Comentario: ["constancia", "constancias"],
  EventoCursoAscenso: ["evento de curso de ascenso", "eventos de curso de ascenso"],
  Asistencia: ["asistencia", "asistencias"],
  Turno: ["turno", "turnos"],
  TurnoAgente: ["asignación de turno", "asignaciones de turno"],
  DiaTurno: ["día de turno", "días de turno"],
  CoberturaTurno: ["cobertura", "coberturas"],
  ExcepcionTurno: ["excepción de turno", "excepciones de turno"],
  RolOrganigrama: ["puesto del organigrama", "puestos del organigrama"],
  Sector: ["sector", "sectores"],
  Rango: ["rango", "rangos"],
  Usuario: ["usuario", "usuarios"],
  SolicitudEdicion: ["pedido de edición", "pedidos de edición"],
  SolicitudFoto: ["pedido de foto", "pedidos de foto"],
  SolicitudVinculacion: ["pedido de vinculación", "pedidos de vinculación"],
  Feriado: ["feriado", "feriados"],
  ConfiguracionApp: ["configuración", "configuraciones"],
  HistorialEstado: ["cambio de estado", "cambios de estado"],
};

export function nombreModelo(modelo: string, cantidad = 1): string {
  const par = MODELOS[modelo];
  if (!par) return modelo;
  return cantidad === 1 ? par[0] : par[1];
}

/** Categoría de terminal para un cambio de estado del legajo. */
export function categoriaEstado(anterior: string | null | undefined, nuevo: string | null | undefined): string {
  switch (nuevo) {
    case "PASE": return "PASE";
    case "BAJA": return "BAJA";
    case "EN_COMISION": return "COMISION";
    case "ACTIVO": return anterior === "PENDIENTE" ? "VALIDACION" : "REINTEGRO";
    default: return "ESTADO";
  }
}

const VERBO: Record<Accion, string> = { CREAR: "Creó", EDITAR: "Editó", BORRAR: "Borró" };

// ─── Helpers ────────────────────────────────────────────────────────────────

const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

function fechaCorta(v: unknown): string {
  if (!v) return "";
  const d = v instanceof Date ? v : new Date(String(v));
  if (isNaN(d.getTime())) return s(v);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

function listaCampos(cambios: Cambio[], max = 4): string {
  const nombres = [...new Set(cambios.map((c) => c.campo))];
  if (nombres.length <= max) return nombres.join(", ");
  return `${nombres.slice(0, max).join(", ")} y ${nombres.length - max} más`;
}

function cambio(cambios: Cambio[], clave: string): Cambio | undefined {
  return cambios.find((c) => c.clave === clave);
}

function recortar(texto: string, max = 70): string {
  const t = texto.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function verboEstado(nuevo: string): string {
  if (nuevo === "APROBADA") return "Aprobó";
  if (nuevo === "RECHAZADA") return "Rechazó";
  if (nuevo === "CANCELADA") return "Canceló";
  return `Pasó a ${nuevo.toLowerCase()}`;
}

// ─── Descripción por modelo ─────────────────────────────────────────────────

export function describir(modelo: string, accion: Accion, ctx: ContextoDescripcion): Descripcion {
  const { reg, cambios } = ctx;

  switch (modelo) {
    case "Agente": {
      if (accion === "CREAR") {
        const tipo = cambio(cambios, "tipoPersonal")?.nuevo;
        return { categoria: "ALTA", resumen: `Alta de legajo${tipo ? ` (${tipo})` : ""}` };
      }
      if (accion === "BORRAR") return { categoria: "ELIMINACION", resumen: "Eliminó el legajo" };

      const estado = cambio(cambios, "estado");
      const resto = cambios.filter((c) => !["estado", "comisionDestino", "motivoRechazo"].includes(c.clave));
      const tambien = resto.length ? ` · también: ${listaCampos(resto, 3)}` : "";

      if (estado) {
        const crudoAnterior = Object.entries(ESTADO_LABEL).find(([, l]) => l === estado.anterior)?.[0] ?? estado.anterior;
        const crudoNuevo = s(reg.estado);
        const destino = s(reg.comisionDestino);
        const extra = [
          crudoNuevo === "EN_COMISION" && destino && !ctx.motivo?.includes(destino) ? `Destino: ${destino}` : "",
          ctx.motivo ? recortar(ctx.motivo, 90) : "",
        ].filter(Boolean).join(" · ");
        return {
          categoria: categoriaEstado(crudoAnterior, crudoNuevo),
          resumen: `${estado.anterior ?? "—"} → ${estado.nuevo ?? "—"}${extra ? ` · ${extra}` : ""}${tambien}`,
        };
      }

      const rechazo = cambio(cambios, "motivoRechazo");
      if (rechazo?.nuevo) {
        return { categoria: "RECHAZO", resumen: `Rechazó la validación: ${recortar(rechazo.nuevo, 90)}${tambien}` };
      }

      const rango = cambio(cambios, "rangoId");
      if (rango) {
        const otros = resto.filter((c) => c.clave !== "rangoId");
        return {
          categoria: "RANGO",
          resumen: `Jerarquía: ${rango.anterior ?? "—"} → ${rango.nuevo ?? "—"}${otros.length ? ` · también: ${listaCampos(otros, 3)}` : ""}`,
        };
      }
      if (resto.length === 1 && resto[0].clave === "fotoUrl") {
        return { categoria: "FOTO", resumen: resto[0].nuevo ? "Cambió la foto del legajo" : "Quitó la foto del legajo" };
      }
      if (resto.length === 1 && resto[0].clave === "usuarioId") {
        return {
          categoria: "VINCULACION",
          resumen: resto[0].nuevo ? `Vinculó el legajo al usuario ${resto[0].nuevo}` : "Desvinculó el legajo de su usuario",
        };
      }
      return { categoria: "EDICION", resumen: `Editó ${listaCampos(resto.length ? resto : cambios)}` };
    }

    case "HistorialEstado": {
      return {
        categoria: categoriaEstado(s(reg.estadoAnterior), s(reg.estadoNuevo)),
        resumen: `${ESTADO_LABEL[s(reg.estadoAnterior)] ?? s(reg.estadoAnterior)} → ${ESTADO_LABEL[s(reg.estadoNuevo)] ?? s(reg.estadoNuevo)}${
          reg.motivo ? ` · ${recortar(s(reg.motivo), 90)}` : ""
        }`,
      };
    }

    case "Licencia": {
      const tipo = TIPO_LICENCIA_LABELS[s(reg.tipo)] ?? s(reg.tipo);
      const rango = `del ${fechaCorta(reg.fechaInicio)} al ${fechaCorta(reg.fechaFin)}`;
      if (accion === "CREAR") {
        return { categoria: "LICENCIA", resumen: `Cargó ${tipo} ${rango}${reg.diasHabiles ? ` (${s(reg.diasHabiles)} días hábiles)` : ""}` };
      }
      if (accion === "BORRAR") return { categoria: "LICENCIA", resumen: `Borró ${tipo} ${rango}` };
      const est = cambio(cambios, "estado");
      if (est && cambios.every((c) => ["estado", "aprobadoPor", "aprobadoEn"].includes(c.clave))) {
        return { categoria: "LICENCIA", resumen: `${verboEstado(s(reg.estado))} ${tipo} ${rango}` };
      }
      return { categoria: "LICENCIA", resumen: `Editó ${tipo} ${rango}: ${listaCampos(cambios)}` };
    }

    case "LicenciaPendiente": {
      const detalle = `${s(reg.cantidadDias)} días pendientes${reg.anio ? ` (${s(reg.anio)})` : ""}`;
      if (accion === "CREAR") return { categoria: "LICENCIA", resumen: `Cargó ${detalle}` };
      if (accion === "BORRAR") return { categoria: "LICENCIA", resumen: `Borró ${detalle}` };
      return { categoria: "LICENCIA", resumen: `Editó días pendientes: ${listaCampos(cambios)}` };
    }

    case "UsoLicenciaPendiente": {
      if (accion === "CREAR") return { categoria: "LICENCIA", resumen: `Usó ${s(reg.cantidadDias)} días pendientes el ${fechaCorta(reg.fecha)}` };
      if (accion === "BORRAR") return { categoria: "LICENCIA", resumen: `Anuló uso de ${s(reg.cantidadDias)} días pendientes del ${fechaCorta(reg.fecha)}` };
      return { categoria: "LICENCIA", resumen: `Editó uso de días pendientes: ${listaCampos(cambios)}` };
    }

    case "EnvioCarpetaMedica": {
      if (accion === "CREAR") return { categoria: "MAIL", resumen: `Envió carpeta médica a ${s(reg.destinatario)}` };
      return { categoria: "MAIL", resumen: `${VERBO[accion]} envío de carpeta médica${cambios.length ? `: ${listaCampos(cambios)}` : ""}` };
    }

    case "Comentario": {
      if (accion === "CREAR") return { categoria: "CONSTANCIA", resumen: `Agregó constancia: «${recortar(s(reg.texto))}»` };
      if (accion === "BORRAR") return { categoria: "CONSTANCIA", resumen: `Borró constancia: «${recortar(s(reg.texto))}»` };
      return { categoria: "CONSTANCIA", resumen: `Editó constancia: «${recortar(s(reg.texto))}»` };
    }

    case "EventoCursoAscenso": {
      const que = s(reg.tipo) === "EXAMEN" ? "examen" : "clase";
      return { categoria: "CURSO", resumen: `${VERBO[accion]} ${que} del curso de ascenso del ${fechaCorta(reg.fecha)}` };
    }

    case "Asistencia":
      return { categoria: "ASISTENCIA", resumen: `${VERBO[accion]} asistencia del ${fechaCorta(reg.fecha)}${reg.estado ? `: ${s(reg.estado)}` : ""}` };

    case "DiaTurno":
      return {
        categoria: "TURNO",
        resumen: `${accion === "BORRAR" ? "Borró" : "Definió"} el día ${fechaCorta(reg.fecha)}${cambios.length && accion !== "BORRAR" ? `: ${listaCampos(cambios)}` : ""}`,
      };

    case "CoberturaTurno": {
      const tipo = s(reg.tipo) === "JEFATURA" ? "jefatura" : "lineal";
      return {
        categoria: "COBERTURA",
        resumen: `${VERBO[accion]} cobertura ${tipo} del ${fechaCorta(reg.fecha)} ${s(reg.horarioDesde)}-${s(reg.horarioHasta)} en ${s(reg.lugar)}`,
      };
    }

    case "TurnoAgente":
      return { categoria: "TURNO", resumen: `${accion === "BORRAR" ? "Quitó" : "Asignó"} turno${cambios.length && accion === "EDITAR" ? `: ${listaCampos(cambios)}` : ""}` };

    case "ExcepcionTurno":
      return { categoria: "TURNO", resumen: `${VERBO[accion]} excepción de turno del ${fechaCorta(reg.fecha)}` };

    case "Turno":
      return { categoria: "TURNO", resumen: `${VERBO[accion]} el turno ${s(reg.nombre)}` };

    case "RolOrganigrama":
      return {
        categoria: "ORGANIGRAMA",
        resumen: `${VERBO[accion]} puesto «${s(reg.etiqueta)}» del organigrama${accion === "EDITAR" && cambios.length ? `: ${listaCampos(cambios)}` : ""}`,
      };

    case "Sector":
      return { categoria: "ORGANIGRAMA", resumen: `${VERBO[accion]} el sector ${s(reg.nombre)}` };

    case "Usuario": {
      const quien = s(reg.email);
      if (accion === "CREAR") return { categoria: "USUARIO", resumen: `Creó el usuario ${quien}` };
      if (accion === "BORRAR") return { categoria: "USUARIO", resumen: `Eliminó el usuario ${quien}` };
      const rol = cambio(cambios, "rol");
      if (rol) return { categoria: "USUARIO", resumen: `Rol de ${quien}: ${rol.anterior ?? "—"} → ${rol.nuevo ?? "—"}` };
      const activo = cambio(cambios, "activo");
      if (activo) return { categoria: "USUARIO", resumen: `${reg.activo ? "Reactivó" : "Desactivó"} el usuario ${quien}` };
      return { categoria: "USUARIO", resumen: `Editó el usuario ${quien}: ${listaCampos(cambios)}` };
    }

    case "SolicitudEdicion":
    case "SolicitudFoto":
    case "SolicitudVinculacion": {
      const que =
        modelo === "SolicitudEdicion" ? "permiso para editar su legajo"
        : modelo === "SolicitudFoto" ? (s(reg.tipo) === "QUITAR" ? "quitar la foto del legajo" : "cambiar la foto del legajo")
        : "vincular su usuario al legajo";
      if (accion === "CREAR") return { categoria: "SOLICITUD", resumen: `Pidió ${que}` };
      if (accion === "BORRAR") return { categoria: "SOLICITUD", resumen: `Borró pedido de ${que}` };
      const est = cambio(cambios, "estado");
      const de = ctx.usuarioObjetivo ? ` de ${ctx.usuarioObjetivo}` : "";
      if (est) {
        const motivo = reg.motivoRechazo && s(reg.estado) === "RECHAZADA" ? ` · ${recortar(s(reg.motivoRechazo), 80)}` : "";
        return { categoria: "SOLICITUD", resumen: `${verboEstado(s(reg.estado))} el pedido${de} para ${que}${motivo}` };
      }
      return { categoria: "SOLICITUD", resumen: `Editó el pedido${de} para ${que}: ${listaCampos(cambios)}` };
    }

    case "Feriado":
      return {
        categoria: "FERIADO",
        resumen: `${VERBO[accion]} feriado ${fechaCorta(reg.fecha)}${reg.nombre ? `: ${s(reg.nombre)}` : ""}${
          accion === "EDITAR" && cambios.length ? ` (cambió ${listaCampos(cambios).toLowerCase()})` : ""
        }`,
      };

    case "ConfiguracionApp":
      return { categoria: "CONFIGURACION", resumen: `${accion === "BORRAR" ? "Borró" : "Cambió"} la configuración «${s(reg.clave)}»` };

    case "Rango":
      return { categoria: "CATALOGO", resumen: `${VERBO[accion]} el rango ${s(reg.nombre)}` };
  }

  return {
    categoria: "OTRO",
    resumen: `${VERBO[accion]} ${nombreModelo(modelo)}${accion === "EDITAR" && cambios.length ? `: ${listaCampos(cambios)}` : ""}`,
  };
}

/** Línea para cambios masivos (updateMany / deleteMany / createMany). */
export function describirMasivo(modelo: string, accion: Accion, cantidad: number, cambios: Cambio[]): Descripcion {
  const categorias: Record<string, string> = {
    Agente: "EDICION", Licencia: "LICENCIA", Usuario: "USUARIO", HistorialRango: "RANGO",
    SolicitudEdicion: "SOLICITUD", SolicitudFoto: "SOLICITUD", SolicitudVinculacion: "SOLICITUD",
    EnvioCarpetaMedica: "MAIL", DiaTurno: "TURNO", CoberturaTurno: "COBERTURA",
  };
  const campos = accion === "EDITAR" && cambios.length ? ` (${listaCampos(cambios)})` : "";
  return {
    categoria: categorias[modelo] ?? "OTRO",
    resumen: `${VERBO[accion]} ${cantidad} ${nombreModelo(modelo, cantidad)}${campos}`,
  };
}
