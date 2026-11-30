-- Additive only: existing incidence columns and records remain untouched.
CREATE TABLE public.seguridad_control_personal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tienda_id integer NOT NULL REFERENCES public.tiendas(id),
  registrado_por integer NOT NULL REFERENCES public.usuarios(id),
  fecha timestamptz NOT NULL DEFAULT now(),
  movimiento text NOT NULL CHECK (movimiento IN ('ingreso', 'salida')),
  nombre_trabajador text NOT NULL CHECK (length(trim(nombre_trabajador)) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.seguridad_observaciones_tienda (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tienda_id integer NOT NULL REFERENCES public.tiendas(id),
  registrado_por integer NOT NULL REFERENCES public.usuarios(id),
  fecha timestamptz NOT NULL DEFAULT now(),
  tipo text NOT NULL CHECK (tipo IN ('requerimiento', 'alerta')),
  area text NOT NULL CHECK (area IN ('piso_venta','textil','calzado','hogar','tecnologia','electro','belleza','bano','caja','almacen','ingreso','exterior','proveedores','otro')),
  observacion text NOT NULL CHECK (length(trim(observacion)) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.seguridad_control_transporte (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tienda_id integer NOT NULL REFERENCES public.tiendas(id),
  registrado_por integer NOT NULL REFERENCES public.usuarios(id),
  fecha timestamptz NOT NULL DEFAULT now(),
  movimiento text NOT NULL CHECK (movimiento IN ('ingreso', 'salida')),
  nombre_transportista text NOT NULL CHECK (length(trim(nombre_transportista)) BETWEEN 1 AND 200),
  bultos integer NOT NULL CHECK (bultos BETWEEN 1 AND 1000000),
  placa text NOT NULL CHECK (placa ~ '^[A-Z0-9-]{3,15}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seguridad_control_personal_store_date_idx ON public.seguridad_control_personal(tienda_id, fecha DESC);
CREATE INDEX seguridad_observaciones_tienda_store_date_idx ON public.seguridad_observaciones_tienda(tienda_id, fecha DESC);
CREATE INDEX seguridad_control_transporte_store_date_idx ON public.seguridad_control_transporte(tienda_id, fecha DESC);
CREATE INDEX seguridad_control_personal_registered_idx ON public.seguridad_control_personal(registrado_por);
CREATE INDEX seguridad_observaciones_tienda_registered_idx ON public.seguridad_observaciones_tienda(registrado_por);
CREATE INDEX seguridad_control_transporte_registered_idx ON public.seguridad_control_transporte(registrado_por);

-- The existing server API authorizes role and assigned store on every request.
ALTER TABLE public.seguridad_control_personal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seguridad_observaciones_tienda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seguridad_control_transporte ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.seguridad_control_personal, public.seguridad_observaciones_tienda, public.seguridad_control_transporte FROM anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.seguridad_control_personal, public.seguridad_observaciones_tienda, public.seguridad_control_transporte TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.seguridad_control_personal_id_seq, public.seguridad_observaciones_tienda_id_seq, public.seguridad_control_transporte_id_seq TO service_role;
