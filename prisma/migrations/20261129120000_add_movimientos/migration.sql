-- CreateTable
CREATE TABLE "movimientos" (
    "id" SERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuarioId" TEXT,
    "usuarioNombre" TEXT,
    "categoria" TEXT NOT NULL,
    "accion" TEXT NOT NULL,
    "modelo" TEXT NOT NULL,
    "registroId" TEXT,
    "agenteId" TEXT,
    "agenteNombre" TEXT,
    "resumen" TEXT NOT NULL,
    "detalle" JSONB,
    "cantidad" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "movimientos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "movimientos_createdAt_idx" ON "movimientos"("createdAt");
CREATE INDEX "movimientos_agenteId_idx" ON "movimientos"("agenteId");
CREATE INDEX "movimientos_usuarioId_idx" ON "movimientos"("usuarioId");
CREATE INDEX "movimientos_categoria_idx" ON "movimientos"("categoria");

-- Historia previa: la terminal arranca con lo que la app ya tenía guardado
-- (ediciones de legajo de audit_logs y cambios de estado de
-- historial_estados), en orden cronológico para que los id queden en orden.
INSERT INTO "movimientos"
  ("createdAt", "usuarioId", "usuarioNombre", "categoria", "accion", "modelo",
   "registroId", "agenteId", "agenteNombre", "resumen", "detalle")
SELECT h."createdAt", h."usuarioId", h."usuarioNombre", h."categoria", 'EDITAR', 'Agente',
       h."agenteId", h."agenteId", h."agenteNombre", h."resumen", h."detalle"
FROM (
  -- Ediciones de datos personales / laborales
  SELECT a."createdAt",
         a."usuarioId",
         a."usuarioNombre",
         'EDICION' AS "categoria",
         a."agenteId",
         CASE WHEN ag."id" IS NULL THEN NULL ELSE upper(ag."apellidos") || ', ' || ag."nombres" END AS "agenteNombre",
         'Editó ' || (SELECT string_agg(c->>'campo', ', ') FROM jsonb_array_elements(a."cambios"::jsonb) c) AS "resumen",
         jsonb_build_object('cambios', a."cambios"::jsonb, 'origen', 'audit_logs') AS "detalle"
  FROM "audit_logs" a
  LEFT JOIN "agentes" ag ON ag."id" = a."agenteId"

  UNION ALL

  -- Cambios de estado (pase, baja, comisión, reintegro)
  SELECT e."createdAt",
         NULL,
         e."usuarioNombre",
         CASE e."estadoNuevo"
           WHEN 'PASE' THEN 'PASE'
           WHEN 'BAJA' THEN 'BAJA'
           WHEN 'EN_COMISION' THEN 'COMISION'
           WHEN 'ACTIVO' THEN CASE WHEN e."estadoAnterior" = 'PENDIENTE' THEN 'VALIDACION' ELSE 'REINTEGRO' END
           ELSE 'ESTADO'
         END,
         e."agenteId",
         CASE WHEN ag."id" IS NULL THEN NULL ELSE upper(ag."apellidos") || ', ' || ag."nombres" END,
         'Estado: ' ||
           CASE e."estadoAnterior" WHEN 'PENDIENTE' THEN 'Pendiente' WHEN 'ACTIVO' THEN 'Activo' WHEN 'BAJA' THEN 'Baja'
             WHEN 'PASE' THEN 'Pase' WHEN 'EN_COMISION' THEN 'En comisión' ELSE e."estadoAnterior" END
           || ' → ' ||
           CASE e."estadoNuevo" WHEN 'PENDIENTE' THEN 'Pendiente' WHEN 'ACTIVO' THEN 'Activo' WHEN 'BAJA' THEN 'Baja'
             WHEN 'PASE' THEN 'Pase' WHEN 'EN_COMISION' THEN 'En comisión' ELSE e."estadoNuevo" END
           || COALESCE(' · ' || NULLIF(e."motivo", ''), ''),
         jsonb_build_object(
           'cambios', jsonb_build_array(jsonb_build_object('campo', 'Estado', 'anterior', e."estadoAnterior", 'nuevo', e."estadoNuevo")),
           'motivo', e."motivo",
           'origen', 'historial_estados')
  FROM "historial_estados" e
  LEFT JOIN "agentes" ag ON ag."id" = e."agenteId"
) h
ORDER BY h."createdAt";
