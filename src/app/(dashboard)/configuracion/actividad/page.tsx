import { redirect } from "next/navigation";
import { esAdminActual, obtenerPromptTerminal, obtenerResumenRegistro } from "@/app/actions/movimientos";
import TerminalActividad from "./TerminalActividad";

// Terminal de actividad: todo cambio de datos hecho en la app, registrado
// automáticamente (ver src/lib/movimientos/registro.ts). Solo administradores.
// Arranca vacía, como una consola: las líneas aparecen al pedirlas con un
// comando (ultimos, hoy, detalle...).
export default async function ActividadPage() {
  if (!(await esAdminActual())) redirect("/dashboard");

  const [resumen, prompt] = await Promise.all([obtenerResumenRegistro(), obtenerPromptTerminal()]);

  return (
    <div className="dashboard-page-in space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-[var(--c-text)]">Registro de actividad</h2>
        <p className="text-sm text-[var(--c-text-muted)] mt-0.5">
          Cada alta, edición, pase, baja, licencia o cambio que se hace en la app queda anotado acá, con quién lo hizo y
          cuándo. Escribí <code className="font-mono">ayuda</code> en la terminal para ver los comandos.
        </p>
      </div>
      <TerminalActividad resumen={resumen} prompt={prompt} />
    </div>
  );
}
