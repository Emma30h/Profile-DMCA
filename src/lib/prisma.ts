import { PrismaClient } from "@prisma/client";
import { conRegistroDeActividad } from "@/lib/movimientos/registro";

// Toda la app usa este cliente, que ya viene con el registro de actividad:
// cada alta/edición/baja queda anotada sola en `movimientos` (ver
// src/lib/movimientos/registro.ts).
function crearCliente() {
  const base = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });
  return conRegistroDeActividad(base);
}

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof crearCliente> | undefined;
};

export const prisma = globalForPrisma.prisma ?? crearCliente();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
