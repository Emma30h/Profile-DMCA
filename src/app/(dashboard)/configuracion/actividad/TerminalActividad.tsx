"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { buscarMovimientos, obtenerMovimiento } from "@/app/actions/movimientos";
import { CATEGORIAS, TURNOS, interpretar } from "@/lib/movimientos/comandos";
import { TIPO_LABEL } from "@/lib/personalLabels";
import type { FiltrosBusqueda, LineaMovimiento } from "@/lib/movimientos/tipos";

// Terminal de actividad: arranca vacía, solo con un mensaje de bienvenida,
// como una consola de verdad. Cada comando imprime su resultado debajo del
// anterior; las líneas de movimientos se pueden abrir con clic para ver el
// detalle. Cualquier línea que no sea un comando se interpreta como búsqueda
// con filtros combinables (ver src/lib/movimientos/comandos.ts).

type Entrada =
  | { tipo: "mov"; clave: string; linea: LineaMovimiento; abiertaAlInicio?: boolean }
  | { tipo: "salida"; clave: string; texto: string; tono: "cmd" | "info" | "error" | "titulo" };

/** Última búsqueda, para que "mas" siga desde donde quedó. */
type Consulta = { filtros: FiltrosBusqueda; descripcion: string; limite: number; idMasViejo: number };

/** Líneas por búsqueda si no se pide otra cantidad con "ultimos N". */
const LIMITE_BUSQUEDA = 50;
const LIMITE_MAXIMO = 500;

const COLOR_CATEGORIA: Record<string, string> = {
  ALTA: "text-emerald-400",
  IMPORTACION: "text-emerald-400",
  VALIDACION: "text-emerald-400",
  REINTEGRO: "text-emerald-400",
  BAJA: "text-red-400",
  ELIMINACION: "text-red-400",
  RECHAZO: "text-red-400",
  PASE: "text-cyan-300",
  COMISION: "text-cyan-300",
  EDICION: "text-amber-300",
  RANGO: "text-amber-300",
  FOTO: "text-amber-300",
  VINCULACION: "text-amber-300",
  LICENCIA: "text-fuchsia-400",
  MAIL: "text-fuchsia-400",
  TURNO: "text-sky-400",
  COBERTURA: "text-sky-400",
  ASISTENCIA: "text-sky-400",
  USUARIO: "text-orange-400",
  SOLICITUD: "text-orange-400",
  CONFIGURACION: "text-orange-400",
};

const AYUDA = `Comandos:
  ultimos N        los últimos N movimientos (sin N: 20)
  hoy | ayer | semana | mes
  mas              sigue con los anteriores de la última búsqueda
  detalle N        el movimiento #N con todo su detalle
  limpiar          limpia la pantalla (también: clear, cls)
  ayuda filtros    cómo buscar y combinar filtros
  ayuda tipos      tipos de movimiento, turnos y tipos de personal
Clic en una línea para abrir o cerrar su detalle. ↑ ↓ repiten comandos. Esc saltea la impresión.`;

const AYUDA_FILTROS = `Filtros (se combinan en cualquier orden):
  hoy  ayer  semana  mes      períodos (la semana arranca el lunes)
  desde 01/11  hasta 15/11    rango de fechas (ambos días incluidos)
  el 24/11                    un día puntual (el año es opcional)
  agente:ponce                efectivo por nombre o apellido (parcial)
  agente:30123456             efectivo por DNI (o el número solo)
  turno:A  turno:"guardia larga"
  tipopersonal:becario        becario, policial, seguridad, tecnico
  tipo:pase  tipo:pase,baja   tipo de movimiento (ver "ayuda tipos")
  usuario:heredia             quién hizo el cambio (usuario:sistema = la app sola)
  "carpeta médica"            texto libre, entre comillas
Ejemplos:
  semana tipo:pase
  mes turno:A tipopersonal:becario
  desde 01/11 hasta 15/11 agente:ponce
  ultimos 100 tipo:licencia usuario:heredia
Sin distinguir mayúsculas ni acentos. Turno y tipo de personal: los que tenía el efectivo en ese momento.`;

const AYUDA_TIPOS = `Tipos de movimiento (tipo:...):
  ${CATEGORIAS.map((c) => c.toLowerCase()).join("  ")}
Grupos: estados (pase, baja, comisión, reintegro, validación)  ingresos  egresos
Turnos (turno:...): ${TURNOS.map((t) => (t.includes(" ") ? `"${t.toLowerCase()}"` : t)).join("  ")}
Tipos de personal (tipopersonal:...): becario  policial  seguridad  tecnico`;

// Clave única por línea impresa (la misma línea puede aparecer varias veces,
// ej. "ultimos" y después "detalle" del mismo #). Aleatoria y no un contador
// del módulo: el contador se reinicia con la recarga en caliente de
// desarrollo mientras la pantalla conserva las líneas, y repetía claves.
const nuevaClave = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `e${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

const salida = (texto: string, tono: "cmd" | "info" | "error" | "titulo" = "info"): Entrada => ({
  tipo: "salida",
  clave: nuevaClave(),
  texto,
  tono,
});

/** Texto de varias líneas → una entrada por línea (así también salen de a una). */
const salidas = (texto: string, tono: "cmd" | "info" | "error" | "titulo" = "info"): Entrada[] =>
  texto.split("\n").map((l) => salida(l, tono));

/**
 * Pausa entre línea y línea del efecto "ipconfig": más lenta con pocas líneas
 * (se aprecia), más rápida con muchas (500 líneas no tardan una eternidad).
 */
function pausaEntreLineas(pendientes: number): number {
  if (pendientes > 150) return 5;
  if (pendientes > 60) return 12;
  if (pendientes > 20) return 22;
  return 38;
}

/** Líneas de la más vieja (arriba) a la más nueva (abajo), como en una consola. */
const aEntradas = (lineas: LineaMovimiento[], abiertas = false): Entrada[] =>
  [...lineas].reverse().map((linea) => ({ tipo: "mov", clave: nuevaClave(), linea, abiertaAlInicio: abiertas }));

function bienvenida(resumen: { total: number; hoy: number; ultimo: string | null }): Entrada[] {
  return [
    salida("Registro de actividad DMCA — Dirección Monitoreo Cordobeses en Alerta", "titulo"),
    salida(
      `${resumen.total} movimientos registrados · ${resumen.hoy} hoy` +
        (resumen.ultimo ? ` · último: ${resumen.ultimo}` : "")
    ),
    salida('Escribí ayuda para ver los comandos. Ejemplos: "ultimos", "hoy", "semana tipo:pase", "agente:ponce".'),
    salida(""),
  ];
}

export default function TerminalActividad({
  resumen,
  prompt,
}: {
  resumen: { total: number; hoy: number; ultimo: string | null };
  /** Usuario de la línea de comandos, ej. "eheredia.admin". */
  prompt: string;
}) {
  const [entradas, setEntradas] = useState<Entrada[]>([]);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [cerradas, setCerradas] = useState<Set<string>>(() => new Set()); // abiertas al inicio que se cerraron
  const [abiertas, setAbiertas] = useState<Set<string>>(() => new Set());
  // Texto del spinner mientras se espera al servidor (null = libre).
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [consulta, setConsulta] = useState<Consulta | null>(null);
  const [texto, setTexto] = useState("");
  const [historial, setHistorial] = useState<string[]>([]);
  const [posHistorial, setPosHistorial] = useState<number | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Cola de impresión: lo que se manda a imprimir sale de a una línea, con
  // una pausa corta entre cada una (efecto "ipconfig" / película). Esc vuelca
  // todo lo pendiente de una.
  const cola = useRef<Entrada[]>([]);
  const timer = useRef<number | null>(null);
  const bienvenidaImpresa = useRef(false);

  function siguienteLinea() {
    const sig = cola.current.shift();
    if (!sig) {
      timer.current = null;
      setImprimiendo(false);
      return;
    }
    setEntradas((prev) => [...prev, sig]);
    timer.current = window.setTimeout(siguienteLinea, pausaEntreLineas(cola.current.length));
  }

  function imprimir(...nuevas: Entrada[]) {
    cola.current.push(...nuevas);
    if (timer.current === null) {
      setImprimiendo(true);
      timer.current = window.setTimeout(siguienteLinea, 0);
    }
  }

  function saltarAnimacion() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const resto = cola.current;
    cola.current = [];
    if (resto.length) setEntradas((prev) => [...prev, ...resto]);
    setImprimiendo(false);
  }

  function vaciarPantalla() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    cola.current = [];
    setImprimiendo(false);
    setEntradas([]);
    setAbiertas(new Set());
    setCerradas(new Set());
  }

  // La bienvenida también "se escribe" al entrar (una sola vez, aunque React
  // monte el efecto dos veces en desarrollo).
  useEffect(() => {
    if (!bienvenidaImpresa.current) {
      bienvenidaImpresa.current = true;
      cola.current.push(...bienvenida(resumen));
    }
    // Si el efecto se desmontó y volvió a montar (modo estricto), retoma la
    // cola donde quedó en vez de dejarla trabada.
    if (cola.current.length && timer.current === null) {
      timer.current = window.setTimeout(() => {
        setImprimiendo(true);
        siguienteLinea();
      }, 150);
    }
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cada vez que se imprime algo, la terminal baja hasta el final.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entradas, ocupado, imprimiendo]); // imprimiendo: el spinner aparece cuando termina de imprimirse el eco

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const enPantalla = entradas.filter((e) => e.tipo === "mov").length;

  function estaAbierta(e: Extract<Entrada, { tipo: "mov" }>) {
    return e.abiertaAlInicio ? !cerradas.has(e.clave) : abiertas.has(e.clave);
  }

  function alternar(e: Extract<Entrada, { tipo: "mov" }>) {
    const set = e.abiertaAlInicio ? setCerradas : setAbiertas;
    set((prev) => {
      const sig = new Set(prev);
      if (sig.has(e.clave)) sig.delete(e.clave);
      else sig.add(e.clave);
      return sig;
    });
  }


  async function buscar(filtros: FiltrosBusqueda, descripcion: string, limite: number, antesDeId?: number) {
    const que = descripcion ? ` (${descripcion})` : "";
    setOcupado(antesDeId ? `Buscando movimientos anteriores${que}` : `Buscando movimientos${que}`);
    try {
      const { lineas, total } = await buscarMovimientos(filtros, { limite, antesDeId });
      if (lineas.length === 0) {
        imprimir(salida(antesDeId ? "No hay más movimientos." : `Sin resultados${que}.`));
        setConsulta(null);
        return;
      }
      const idMasViejo = Math.min(...lineas.map((l) => l.id));
      const hayMas = lineas.length === limite;
      const cuantos =
        total !== null
          ? `${total} ${total === 1 ? "movimiento encontrado" : "movimientos encontrados"}${que}` +
            (total > lineas.length ? ` · mostrando los ${lineas.length} más recientes` : "")
          : `${lineas.length} más`;
      imprimir(...aEntradas(lineas), salida(`${cuantos}.${hayMas ? ' Escribí "mas" para ver los anteriores.' : ""}`));
      setConsulta(hayMas ? { filtros, descripcion, limite, idMasViejo } : null);
    } catch {
      imprimir(salida("No se pudo hacer la búsqueda. Probá de nuevo.", "error"));
    } finally {
      setOcupado(null);
    }
  }

  async function mostrarDetalle(id: number) {
    setOcupado(`Buscando el movimiento #${id}`);
    try {
      const linea = await obtenerMovimiento(id);
      if (!linea) imprimir(salida(`No existe el movimiento #${id}.`, "error"));
      else imprimir(...aEntradas([linea], true));
    } catch {
      imprimir(salida("No se pudo traer el movimiento. Probá de nuevo.", "error"));
    } finally {
      setOcupado(null);
    }
  }

  function ejecutar(comando: string) {
    const [nombre, ...args] = comando.trim().split(/\s+/);
    const eco = salida(`$ ${comando}`, "cmd");

    switch (nombre?.toLowerCase()) {
      case "ayuda":
      case "help": {
        const tema = args[0]?.toLowerCase();
        imprimir(
          eco,
          ...salidas(tema?.startsWith("filtro") ? AYUDA_FILTROS : tema?.startsWith("tipo") ? AYUDA_TIPOS : AYUDA)
        );
        return;
      }

      case "limpiar":
      case "clear":
      case "cls":
        vaciarPantalla();
        return;

      case "mas":
      case "más":
        if (!consulta) {
          imprimir(eco, salida('No hay una búsqueda para continuar. Probá "ultimos" o "hoy".', "error"));
          return;
        }
        imprimir(eco);
        void buscar(consulta.filtros, consulta.descripcion, consulta.limite, consulta.idMasViejo);
        return;

      case "detalle": {
        const id = Number(args[0]?.replace("#", ""));
        if (!Number.isInteger(id) || id < 1) {
          imprimir(eco, salida("Uso: detalle N   (ej: detalle 298)", "error"));
          return;
        }
        imprimir(eco);
        void mostrarDetalle(id);
        return;
      }

      default: {
        // Todo lo demás es una búsqueda: "hoy", "semana tipo:pase", "ultimos 50"...
        const r = interpretar(comando);
        if (!r.ok) {
          imprimir(eco, salida(r.error, "error"));
          return;
        }
        const limite = Math.min(r.limite ?? LIMITE_BUSQUEDA, LIMITE_MAXIMO);
        imprimir(eco, ...(r.limite && r.limite > LIMITE_MAXIMO ? [salida(`Se muestran como máximo ${LIMITE_MAXIMO} por vez.`)] : []));
        void buscar(r.filtros, r.descripcion, limite);
      }
    }
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    const comando = texto.trim();
    if (!comando || ocupado) return;
    // Un comando nuevo mientras todavía se está imprimiendo: se vuelca lo
    // pendiente de una y se sigue con el nuevo.
    if (imprimiendo) saltarAnimacion();
    setHistorial((h) => [...h.filter((c) => c !== comando), comando]);
    setPosHistorial(null);
    setTexto("");
    ejecutar(comando);
  }

  function teclas(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      saltarAnimacion();
      return;
    }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    if (historial.length === 0) return;
    e.preventDefault();
    const actual = posHistorial ?? historial.length;
    const sig = e.key === "ArrowUp" ? Math.max(0, actual - 1) : Math.min(historial.length, actual + 1);
    setPosHistorial(sig === historial.length ? null : sig);
    setTexto(sig === historial.length ? "" : historial[sig]);
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0a0e13] shadow-lg">
      {/* Barra de título */}
      <div className="flex items-center gap-3 border-b border-slate-800 bg-[#11161d] px-3 py-2">
        <div className="flex gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70" />
        </div>
        <span className="font-mono text-[12px] text-slate-400">registro@dmca: ~/actividad</span>
        {enPantalla > 0 && (
          <span className="ml-auto font-mono text-[11px] text-slate-500">
            {enPantalla} {enPantalla === 1 ? "línea" : "líneas"} en pantalla
          </span>
        )}
      </div>

      {/* Salida */}
      <div
        ref={scrollRef}
        onClick={(e) => {
          if (e.target === e.currentTarget) inputRef.current?.focus({ preventScroll: true });
        }}
        className="h-[65vh] overflow-y-auto py-2 font-mono text-[12px] leading-5 text-slate-300"
      >
        {entradas.map((e) =>
          e.tipo === "salida" ? (
            <p
              key={e.clave}
              className={`min-h-5 whitespace-pre-wrap px-3 ${
                e.tono === "cmd"
                  ? "mt-1 text-slate-100"
                  : e.tono === "error"
                    ? "text-red-400"
                    : e.tono === "titulo"
                      ? "font-semibold text-emerald-400"
                      : "text-slate-400"
              }`}
            >
              {e.texto}
            </p>
          ) : (
            <LineaTerminal key={e.clave} linea={e.linea} abierta={estaAbierta(e)} onAlternar={() => alternar(e)} />
          )
        )}

        {/* Spinner de consola mientras se espera al servidor */}
        {ocupado && !imprimiendo && <SpinnerConsola texto={ocupado} />}
      </div>

      {/* Línea de comandos, fija abajo */}
      <form
        onSubmit={enviar}
        className="flex items-center gap-2 border-t border-slate-800 bg-[#0d1218] px-3 py-2 font-mono text-[12px]"
      >
        <span className="shrink-0 text-emerald-400">{prompt}@dmca</span>
        <span className="-ml-2 shrink-0 text-slate-500">:~$</span>
        <input
          ref={inputRef}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={teclas}
          placeholder={entradas.length === 0 && !imprimiendo ? "escribí ayuda" : undefined}
          spellCheck={false}
          autoComplete="off"
          aria-label="Comando"
          // !important: los estilos globales de input (globals.css) le ponen
          // fondo, borde y padding; en la terminal tiene que ser invisible.
          className="min-w-0 flex-1 appearance-none !border-0 !bg-transparent !p-0 font-mono text-[12px] text-slate-100 caret-emerald-400 !shadow-none !outline-none !ring-0 placeholder:text-slate-600"
        />
        {imprimiendo && <span className="shrink-0 text-slate-600">Esc para saltar</span>}
      </form>
    </div>
  );
}

function LineaTerminal({
  linea,
  abierta,
  onAlternar,
}: {
  linea: LineaMovimiento;
  abierta: boolean;
  onAlternar: () => void;
}) {
  const color = COLOR_CATEGORIA[linea.categoria] ?? "text-slate-400";
  const cambios = linea.detalle?.cambios ?? [];
  const registros = (linea.detalle?.registros ?? []).filter(
    (r): r is { id: string | null; nombre: string } => typeof r === "object" && r !== null && "nombre" in r
  );

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={abierta}
        onClick={onAlternar}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onAlternar();
          }
        }}
        className={`flex cursor-pointer flex-wrap gap-x-3 px-3 hover:bg-white/[0.04] sm:flex-nowrap ${abierta ? "bg-white/[0.04]" : ""}`}
      >
        <span className="shrink-0 text-slate-500">{linea.fecha}</span>
        <span className="w-[18ch] shrink-0 truncate uppercase text-slate-300" title={linea.usuario}>
          {linea.usuario}
        </span>
        <span className={`w-[12ch] shrink-0 font-semibold ${color}`}>{linea.categoria}</span>
        <span className="min-w-0 basis-full sm:basis-auto sm:flex-1">
          {linea.agente &&
            (linea.agenteId ? (
              <Link
                href={`/personal/${linea.agenteId}`}
                onClick={(e) => e.stopPropagation()}
                className="font-semibold text-slate-100 hover:underline"
              >
                {linea.agente}
              </Link>
            ) : (
              <span className="font-semibold text-slate-100">{linea.agente}</span>
            ))}
          {linea.agente && <span className="text-slate-600"> — </span>}
          <span className="text-slate-300">{linea.resumen}</span>
        </span>
        <span className="hidden shrink-0 text-slate-600 sm:inline">#{linea.id}</span>
      </div>

      {abierta && (
        <div className="mb-1 ml-5 border-l border-slate-700 py-1 pl-4 text-slate-400">
          {cambios.length > 0 ? (
            cambios.map((c, i) => (
              <p key={i} className="break-words">
                <span className="text-slate-500">{c.campo}:</span>{" "}
                {c.anterior !== null && (
                  <>
                    <span className="text-red-300/80">{c.anterior}</span>
                    <span className="text-slate-600"> → </span>
                  </>
                )}
                <span className="text-emerald-300">{c.nuevo ?? "—"}</span>
              </p>
            ))
          ) : registros.length === 0 ? (
            <p className="text-slate-500">Sin detalle de campos.</p>
          ) : null}
          {linea.detalle?.motivo && (
            <p className="break-words">
              <span className="text-slate-500">Motivo:</span> {linea.detalle.motivo}
            </p>
          )}
          {registros.length > 0 && (
            <p className="break-words">
              <span className="text-slate-500">Legajos:</span> {registros.map((r) => r.nombre).join(" · ")}
            </p>
          )}
          {(linea.agenteTurno || linea.agenteTipoPersonal) && (
            <p className="text-slate-500">
              {[
                linea.agenteTurno && `Turno ${linea.agenteTurno}`,
                linea.agenteTipoPersonal && (TIPO_LABEL[linea.agenteTipoPersonal] ?? linea.agenteTipoPersonal),
              ]
                .filter(Boolean)
                .join(" · ")}
              <span className="text-slate-600"> (en ese momento)</span>
            </p>
          )}
          <p className="text-slate-600">
            #{linea.id} · {linea.accion.toLowerCase()}
            {linea.cantidad > 1 ? ` · ${linea.cantidad} registros` : ""}
            {linea.detalle?.origen ? " · importado del historial anterior" : ""}
          </p>
        </div>
      )}
    </div>
  );
}

// Spinner de puntos que giran, el de las consolas (VS Code, npm, git), con
// el tiempo transcurrido a partir del primer segundo.
const CUADROS_SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function SpinnerConsola({ texto }: { texto: string }) {
  const [paso, setPaso] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setPaso((p) => p + 1), 80);
    return () => window.clearInterval(id);
  }, []);

  const segundos = (paso * 80) / 1000;

  return (
    <p className="px-3 text-slate-400" role="status" aria-live="polite">
      <span className="text-emerald-400">{CUADROS_SPINNER[paso % CUADROS_SPINNER.length]}</span> {texto}…
      {segundos >= 1 && <span className="text-slate-600"> {segundos.toFixed(1)}s</span>}
    </p>
  );
}
