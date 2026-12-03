ALTER TABLE public.capacitaciones_marketing ADD COLUMN curso_id INTEGER REFERENCES public.cursos(id) ON DELETE RESTRICT;
CREATE INDEX capacitaciones_marketing_curso_idx ON public.capacitaciones_marketing(curso_id);
UPDATE public.capacitaciones_marketing AS m SET curso_id = c.id FROM public.cursos AS c WHERE m.titulo = c.nombre AND c.competencia = 'OBLIGATORIO' AND c.activo = true;
