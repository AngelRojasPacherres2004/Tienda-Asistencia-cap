export function stockSnapshotConflict(cutoff, existing, incomingCount) {
  return `El stock del ${cutoff} ya esta publicado con ${existing.row_count} filas, ` +
    `pero el recalculo contiene ${incomingCount} filas o una firma distinta. ` +
    'No se reemplazo el stock publicado. ' +
    'Para publicar existencias actualizadas, selecciona un Excel de Stock con el saldo real del nuevo corte, ' +
    'junto con los otros reportes de esa fecha. ' +
    'No cambies la fecha de un Stock antiguo. Para corregir el mismo corte historico, primero hay que conciliar sus datos.';
}
