const constraintMessages = {
  incidencias_tipo_check: "No se pudo guardar el tipo de incidencia seleccionado. Comunícate con el administrador para habilitarlo.",
  incidencias_area_check: "No se pudo guardar el área seleccionada. Comunícate con el administrador para habilitarla.",
  incidencias_gravedad_check: "Selecciona una gravedad válida: baja, media o alta.",
  incidencias_estado_check: "Selecciona un estado válido para la incidencia.",
  incidencias_detencion_detalle_check: "Completa el detalle de la detención antes de enviar la incidencia.",
  incidencia_productos_cantidad_check: "La cantidad de cada producto debe ser mayor a cero.",
  incidencia_productos_valor_check: "El precio de los productos no puede ser negativo.",
  incidencia_productos_producto_no_vacio: "Completa el nombre de cada producto agregado.",
  incidencia_personas_nombre_no_vacio: "Completa el nombre de cada persona agregada.",
  incidencia_personas_rol_no_vacio: "Selecciona el rol de cada persona agregada.",
};

export function databaseErrorResponse(error) {
  if (error.code === "23505") return { status: 409, message: "Ya existe un registro con esos datos." };
  if (error.code === "23503") return { status: 409, message: "Uno de los registros relacionados ya no está disponible o está en uso. Actualiza la información e intenta nuevamente." };
  if (error.code === "23514") {
    const constraint = error.constraint || String(error.message || "").match(/check constraint "([^"]+)"/i)?.[1];
    return { status: 400, message: constraintMessages[constraint] || "Uno de los datos no es válido. Revisa el formulario e intenta nuevamente. Si el problema continúa, comunícate con el administrador." };
  }
  if (["23502", "22P02", "22007", "22008", "22003", "22001"].includes(error.code)) return { status: 400, message: "Hay un dato incompleto o con un formato no válido. Revisa los campos del formulario e intenta nuevamente." };
  if (["42P01", "42703", "PGRST204", "PGRST205"].includes(error.code)) return { status: 503, message: "Esta función no está disponible temporalmente. Intenta más tarde; si el problema continúa, comunícate con el administrador." };
  if (["42501", "PGRST301"].includes(error.code)) return { status: 403, message: "Tu cuenta no tiene permiso para realizar esta operación. Comunícate con el administrador." };
  return { status: 500, message: "No se pudo completar la operación en este momento. Intenta nuevamente en unos minutos." };
}
