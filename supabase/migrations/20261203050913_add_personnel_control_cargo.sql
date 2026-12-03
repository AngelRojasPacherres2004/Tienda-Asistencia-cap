ALTER TABLE public.seguridad_control_personal
  ADD COLUMN cargo text
  CONSTRAINT seguridad_control_personal_cargo_check
  CHECK (cargo IS NULL OR (length(btrim(cargo)) BETWEEN 1 AND 200));
