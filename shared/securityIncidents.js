const securityTypes = new Set(["robo", "robo_frustrado", "robo_interno", "estafa", "asalto", "fiscalizacion", "cambio_precio"]);

export const securityIncidentLabels = {
  robo: "Presunto robo", robo_frustrado: "Presunto robo frustrado", robo_interno: "Presunto robo interno",
  estafa: "Presunta estafa", asalto: "Presunto asalto", fiscalizacion: "Fiscalización",
  cambio_precio: "Cambio de precio", otro: "Otra incidencia de seguridad",
};

export function isSecurityIncident(row) {
  return securityTypes.has(row?.tipo) || row?.tipo === "otro" && row?.asunto === "Otra incidencia de seguridad";
}
