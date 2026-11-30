CREATE TABLE public.servicios_terceros_marketing (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre_razon_social text NOT NULL CHECK (length(trim(nombre_razon_social)) BETWEEN 1 AND 200),
  telefono text NOT NULL CHECK (length(telefono) <= 30 AND telefono ~ '^[+0-9 ()-]+$' AND length(regexp_replace(telefono, '[^0-9]', '', 'g')) BETWEEN 7 AND 15),
  tipo_servicio text NOT NULL CHECK (length(trim(tipo_servicio)) BETWEEN 1 AND 100),
  fecha_inicio date NOT NULL,
  fecha_fin date NOT NULL CHECK (fecha_fin >= fecha_inicio),
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'en_curso', 'completado', 'cancelado')),
  campana_id bigint REFERENCES public.campanas_marketing(id) ON DELETE SET NULL,
  registrado_por integer NOT NULL REFERENCES public.usuarios(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX servicios_terceros_marketing_owner_created_idx ON public.servicios_terceros_marketing(registrado_por, created_at DESC);
CREATE INDEX servicios_terceros_marketing_campaign_idx ON public.servicios_terceros_marketing(campana_id);

-- This app uses its authenticated server API; clients have no direct table access.
ALTER TABLE public.servicios_terceros_marketing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.servicios_terceros_marketing FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.servicios_terceros_marketing TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.servicios_terceros_marketing_id_seq TO service_role;
