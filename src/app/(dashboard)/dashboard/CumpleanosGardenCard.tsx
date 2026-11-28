import type { CumpleanosHoy } from "@/lib/cumpleanosPersonal";
import CalendarioGardenLink from "./CalendarioGardenLink";

export default function CumpleanosGardenCard({ cumpleanos }: { cumpleanos: CumpleanosHoy[] }) {
  return (
    // relative + min-h-full: el logo del Calendario va absoluto, pegado a la
    // esquina inferior derecha de la sección (en desktop, la sección se estira
    // hasta el fondo del aside; con muchos cumpleaños crece con el contenido).
    // pb-10 (40px) > alto del logo con su margen (6 + 26px): nunca pisa el
    // último nombre, haya los cumpleaños que haya.
    <div className="relative min-h-full p-4.5 pb-10">
      <h3 className="text-[11px] font-semibold text-[var(--c-text-muted)] uppercase tracking-wide mb-2.5">
        Cumpleaños de personal del Garden
      </h3>
      {cumpleanos.length === 0 ? (
        <p className="text-[13px] text-[var(--c-text-faint)]">Sin cumpleaños hoy.</p>
      ) : (
        <ul className="space-y-2">
          {cumpleanos.map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-[13px] text-[var(--c-text)]">
              <span className="shrink-0">🎂</span>
              <span>
                {c.nombreCompleto}
                {c.area && <span className="text-[var(--c-text-faint)]"> · {c.area}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="absolute bottom-1.5 right-1.5">
        <CalendarioGardenLink />
      </div>
    </div>
  );
}
