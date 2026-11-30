ALTER TABLE public.validaciones_marketing
  ADD COLUMN fecha_inicio date,
  ADD COLUMN fecha_fin date,
  ADD COLUMN tiendas_ids integer[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT validaciones_marketing_fechas_check CHECK (
    (fecha_inicio IS NULL AND fecha_fin IS NULL)
    OR (fecha_inicio IS NOT NULL AND fecha_fin IS NOT NULL AND fecha_fin >= fecha_inicio)
  );

-- Recover the approved schedule for validations already linked to a campaign.
UPDATE public.validaciones_marketing AS v
SET fecha_inicio = c.fecha_inicio, fecha_fin = c.fecha_fin, tiendas_ids = c.tiendas_ids
FROM public.campanas_marketing AS c
WHERE v.campana_id = c.id;
