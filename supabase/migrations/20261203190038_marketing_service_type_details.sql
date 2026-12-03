-- Existing services keep their details empty until edited.
ALTER TABLE public.servicios_terceros_marketing
  ADD COLUMN link text CHECK (link IS NULL OR (length(link) <= 2000 AND link ~ '^https?://[^[:space:]]+$')),
  ADD COLUMN alcance bigint CHECK (alcance BETWEEN 0 AND 9007199254740991),
  ADD COLUMN tipo_medio text CHECK (tipo_medio IN ('Televisión', 'Radio', 'Prensa escrita', 'Medio digital', 'Otros')),
  ADD COLUMN descripcion text CHECK (descripcion IS NULL OR length(trim(descripcion)) BETWEEN 1 AND 4000);
