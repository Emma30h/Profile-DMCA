-- Foto del efectivo al momento del movimiento + textos normalizados para
-- los filtros de la terminal de actividad.
ALTER TABLE "movimientos" ADD COLUMN "agenteTurno" TEXT;
ALTER TABLE "movimientos" ADD COLUMN "agenteTipoPersonal" TEXT;
ALTER TABLE "movimientos" ADD COLUMN "agenteBusqueda" TEXT;
ALTER TABLE "movimientos" ADD COLUMN "textoBusqueda" TEXT;

CREATE INDEX "movimientos_agenteTurno_idx" ON "movimientos"("agenteTurno");
CREATE INDEX "movimientos_agenteTipoPersonal_idx" ON "movimientos"("agenteTipoPersonal");

-- Historia ya cargada: no se sabe qué turno / tipo tenía cada efectivo en ese
-- momento, así que se usa el actual. Los movimientos nuevos guardan el real.
UPDATE "movimientos" m
SET "agenteTurno" = ag."turno",
    "agenteTipoPersonal" = ag."tipoPersonal",
    "agenteBusqueda" = translate(
      lower(ag."apellidos" || ' ' || ag."nombres" || ' ' || substring(regexp_replace(ag."cuil", '\D', '', 'g') from 3 for 8)),
      'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc')
FROM "agentes" ag
WHERE ag."id" = m."agenteId";

-- Movimientos de legajos que ya no existen: al menos el nombre guardado.
UPDATE "movimientos"
SET "agenteBusqueda" = translate(lower(replace("agenteNombre", ',', '')), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc')
WHERE "agenteBusqueda" IS NULL AND "agenteNombre" IS NOT NULL;

UPDATE "movimientos"
SET "textoBusqueda" = translate(
  lower(
    coalesce("resumen", '') || ' ' || coalesce("usuarioNombre", 'sistema') || ' ' ||
    coalesce("agenteNombre", '') || ' ' || "categoria" || ' ' || coalesce("detalle"::text, '')
  ),
  'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc');
