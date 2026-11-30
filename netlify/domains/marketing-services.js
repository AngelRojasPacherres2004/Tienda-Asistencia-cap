import { serviceStatuses, validMarketingDate } from '../../shared/marketing-options.js';

export function createMarketingServicesDomain({ supabase, bodyOf, cleanText, httpError, dbError, readAllResult }) {
  async function servicePayload(event, user) {
    const d = bodyOf(event);
    const nombre_razon_social = cleanText(d.nombre_razon_social);
    const telefono = cleanText(d.telefono);
    const tipo_servicio = cleanText(d.tipo_servicio);
    if (!nombre_razon_social || nombre_razon_social.length > 200) throw httpError('Completa el nombre o razón social (máximo 200 caracteres).', 400);
    if (!/^[+\d\s()-]+$/.test(telefono) || !/^\d{7,15}$/.test(telefono.replace(/\D/g, '')) || telefono.length > 30) throw httpError('Ingresa un teléfono válido de 7 a 15 dígitos; puedes incluir el código de país.', 400);
    if (!tipo_servicio || tipo_servicio.length > 100) throw httpError('Completa el tipo de servicio (máximo 100 caracteres).', 400);
    if (!Object.hasOwn(serviceStatuses, d.estado)) throw httpError('Selecciona un estado válido para el servicio.', 400);
    if (!validMarketingDate(d.fecha_inicio) || !validMarketingDate(d.fecha_fin) || d.fecha_fin < d.fecha_inicio) throw httpError('Revisa las fechas de acción del servicio.', 400);
    const campana_id = d.campana_id === '' || d.campana_id == null ? null : Number(d.campana_id);
    if (campana_id !== null) {
      if (!Number.isSafeInteger(campana_id) || campana_id <= 0) throw httpError('Selecciona una campaña válida.', 400);
      const campaign = await supabase.from('campanas_marketing').select('id').eq('id', campana_id).eq('creado_por', user.id).eq('registro_completado', true).maybeSingle();
      if (campaign.error) throw dbError(campaign.error);
      if (!campaign.data) throw httpError('La campaña no pertenece a este equipo o no está registrada.', 403);
    }
    return { nombre_razon_social, telefono, tipo_servicio, fecha_inicio: d.fecha_inicio, fecha_fin: d.fecha_fin, estado: d.estado, campana_id };
  }

  async function listMarketingServices(user) {
    const result = await readAllResult(supabase.from('servicios_terceros_marketing').select('*').eq('registrado_por', user.id).order('created_at', { ascending: false }));
    if (result.error) throw dbError(result.error);
    return result.data || [];
  }

  async function saveMarketingService(event, user, id = null) {
    // Check ownership before accepting an edit or validating its linked campaign.
    if (id !== null) {
      const current = await supabase.from('servicios_terceros_marketing').select('id').eq('id', id).eq('registrado_por', user.id).maybeSingle();
      if (current.error) throw dbError(current.error);
      if (!current.data) throw httpError('El servicio no existe o no pertenece a este equipo.', 404);
    }
    const payload = await servicePayload(event, user);
    const query = id === null
      ? supabase.from('servicios_terceros_marketing').insert({ ...payload, registrado_por: user.id })
      : supabase.from('servicios_terceros_marketing').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', id).eq('registrado_por', user.id);
    const result = await query.select('*').single();
    if (result.error) throw dbError(result.error);
    return result.data;
  }
  return { listMarketingServices, saveMarketingService };
}
