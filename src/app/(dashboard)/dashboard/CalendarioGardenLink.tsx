import Image from "next/image";
import { hoyCordoba } from "@/lib/semanaCordoba";

// Acceso directo a la app hermana "Calendario Garden": solo el logo, en la
// esquina inferior derecha de "Cumpleaños de personal del Garden". Usa la misma variable que la
// integración de efemérides (src/lib/calendarioGarden.ts); si no está
// configurada, no se muestra nada.
export default function CalendarioGardenLink() {
  const baseUrl = process.env.CALENDARIO_GARDEN_URL;
  if (!baseUrl) return null;

  // Abre directo el día de hoy (hora de Córdoba, no la del servidor) en la
  // ruta del Calendario /mes/{mes}/dia/{día}.
  const hoy = hoyCordoba();
  const url = `${baseUrl.replace(/\/$/, "")}/mes/${hoy.getUTCMonth() + 1}/dia/${hoy.getUTCDate()}`;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title="Abrir Calendario Garden en el día de hoy"
      aria-label="Abrir Calendario Garden en el día de hoy"
      className="block shrink-0 rounded-md p-1 opacity-50 transition-opacity hover:opacity-100 focus-visible:opacity-100"
    >
      <Image src="/logo-calendario-garden.png" alt="" width={18} height={18} className="h-[18px] w-[18px]" />
    </a>
  );
}
