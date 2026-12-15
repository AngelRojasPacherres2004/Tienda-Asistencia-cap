import { observationTypes, securityAreas } from "../../shared/security-logs.js";
import { securityIncidentLabels } from "../../shared/securityIncidents.js";
export function createSecurityDomain({ supabase, dbError, httpError, todayISO, isISODate, fetchAllReportPages, isSecurityIncident, csvLine, businessDate, formatLimaTime, humanize, createExcelWorkbook, excelResponse }) {
  const securityReportColumns = ["tipo_registro", "fecha", "tienda", "rango_hora", "hora_evento", "visitantes", "tipo_incidencia", "gravedad", "estado", "descripcion", "unidades_afectadas", "valor_referencial"];
  const securityReportLabels = ["Tipo de registro", "Fecha", "Tienda", "Rango horario", "Hora del hecho", "Visitantes", "Tipo de incidencia", "Gravedad", "Estado", "Descripción", "Unidades afectadas", "Valor referencial (S/)"];
  const securityPageSize = 20;
  async function exportSheet(name, rows, labels, keys, from, to) {
    const workbook = await createExcelWorkbook();
    const sheet = workbook.addWorksheet(name);
    sheet.columns = keys.map((key, index) => ({ key, header: labels[index] }));
    sheet.addRows(rows);
    const traffic = rows.filter(row => row.tipo_registro === 'Tráfico');
    if (traffic.length) {
      const matrix = workbook.addWorksheet('Matriz de tráfico');
      const source = workbook.addWorksheet('Datos matriz'); source.state = 'veryHidden';
      source.addRow(['Fecha','Tienda','Horario','Visitantes']);
      traffic.forEach(row => source.addRow([row.fecha.slice(0,10),row.tienda,row.rango_hora,Number(row.visitantes)||0]));
      const stores = ['Todas las tiendas',...new Set(traffic.map(row=>row.tienda).sort())];
      stores.forEach((store,i)=>source.getCell(i+1,6).value=store);
      workbook.definedNames.add(`'Datos matriz'!$F$1:$F$${stores.length}`, 'TiendasMatriz');
      matrix.getCell('A1').value='Matriz de tráfico por hora';matrix.getCell('A1').font={name:'Aptos',size:14,bold:true,color:{argb:'FF173F68'}};
      matrix.getCell('A2').value=`Período: ${from} al ${to}. Selecciona una tienda en B3.`;
      matrix.getCell('A3').value='Tienda';matrix.getCell('B3').value=stores[0];matrix.getCell('B3').dataValidation={type:'list',allowBlank:false,formulae:['TiendasMatriz'],showErrorMessage:true,errorStyle:'stop',error:'Selecciona una tienda de la lista.'};matrix.getCell('B3').fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFF2CC'}};
      const dates=[];for(let d=new Date(from+'T12:00:00Z');d.toISOString().slice(0,10)<=to;d.setUTCDate(d.getUTCDate()+1))dates.push(d.toISOString().slice(0,10));
      const hours=[...new Set(traffic.map(row=>row.rango_hora))].sort(); const end=traffic.length+1;
      matrix.getCell(5,1).value='Hora / día';dates.forEach((date,i)=>{matrix.getCell(5,i+2).value=date;matrix.getColumn(i+2).width=15;});const totalCol=dates.length+2;matrix.getCell(5,totalCol).value='Total por hora';matrix.getColumn(totalCol).width=18;
      hours.forEach((hour,i)=>{const r=i+6;matrix.getCell(r,1).value=hour;dates.forEach((date,j)=>{const col=matrix.getColumn(j+2).letter;matrix.getCell(r,j+2).value={formula:`IF($B$3="Todas las tiendas",SUMIFS('Datos matriz'!$D$2:$D$${end},'Datos matriz'!$A$2:$A$${end},${col}$5,'Datos matriz'!$C$2:$C$${end},$A${r}),SUMIFS('Datos matriz'!$D$2:$D$${end},'Datos matriz'!$A$2:$A$${end},${col}$5,'Datos matriz'!$C$2:$C$${end},$A${r},'Datos matriz'!$B$2:$B$${end},$B$3))`,result:traffic.filter(x=>x.fecha.slice(0,10)===date&&x.rango_hora===hour).reduce((s,x)=>s+Number(x.visitantes||0),0)};});matrix.getCell(r,totalCol).value={formula:`SUM(B${r}:${matrix.getColumn(totalCol-1).letter}${r})`};});
      const last=hours.length+5;matrix.getCell(last+1,1).value='Total por día';for(let col=2;col<=totalCol;col++){const letter=matrix.getColumn(col).letter;matrix.getCell(last+1,col).value={formula:`SUM(${letter}6:${letter}${last})`};}
      matrix.addConditionalFormatting({ref:`B6:${matrix.getColumn(totalCol-1).letter}${last}`,rules:[{type:'colorScale',cfvo:[{type:'min'},{type:'percentile',value:50},{type:'max'}],color:[{argb:'FFF1B7B0'},{argb:'FFFFF1CE'},{argb:'FF80B48A'}]}]});
      matrix.getColumn(1).width=22;matrix.views=[{state:'frozen',xSplit:1,ySplit:5,showGridLines:false}];matrix.eachRow(row=>{row.height=24;row.eachCell(cell=>{cell.font={...cell.font,name:'Aptos',size:cell.row===1?14:10};cell.alignment={vertical:'middle',horizontal:cell.row>=5?'center':'left'};if(cell.row>=6)cell.numFmt='#,##0';});});for(const r of [5,last+1])matrix.getRow(r).eachCell(cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF173F68'}};cell.font={name:'Aptos',size:10,bold:true,color:{argb:'FFFFFFFF'}};});
      matrix.pageSetup={orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:1};workbook.calcProperties.fullCalcOnLoad=true;
    }
    return excelResponse(workbook, `${name.toLowerCase()}-${from}-${to}.xlsx`);
  }
  const securityIncidentFilter = 'tipo.in.(robo,robo_frustrado,robo_interno,estafa,asalto,fiscalizacion,cambio_precio),and(tipo.eq.otro,asunto.eq."Otra incidencia de seguridad")';

  async function securityPreviewRows(request, first, last) {
    const rows = [];
    let total = 0;
    for (let offset = first; offset <= last; offset += 1000) {
      const end = Math.min(last, offset + 999);
      const { data, count, error } = await request.range(offset, end);
      if (error) throw dbError(error);
      if (offset === first) total = count || 0;
      rows.push(...(data || []));
      if (!data || data.length < end - offset + 1) break;
    }
    return { rows, total };
  }

  async function securityAdminReport(event) {
    const query = event.queryStringParameters || {};
    const kind = ["todo", "trafico", "incidencias", "personal", "observaciones"].includes(query.tipo) ? query.tipo : "todo";
    const today = todayISO();
    const desde = query.desde || `${today.slice(0, 7)}-01`;
    const hasta = query.hasta || today;
    if (kind !== "personal" && (!isISODate(desde) || !isISODate(hasta) || desde > hasta
      || (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000 > 30)) {
      throw httpError("Selecciona un período válido de hasta 31 días.", 400);
    }
    const storeId = query.tienda_id ? Number(query.tienda_id) : null;
    if (query.tienda_id && (!Number.isInteger(storeId) || storeId < 1)) throw httpError("Tienda no válida.", 400);
    const { data: stores, error: storesError } = await supabase.from("tiendas").select("id,nombre").order("nombre");
    if (storesError) throw dbError(storesError);
    if (storeId && !stores.some(store => store.id === storeId)) throw httpError("Tienda no encontrada.", 404);
    const storeNames = new Map(stores.map(store => [store.id, store.nombre]));
    const page = Math.min(10000, Math.max(1, Number.parseInt(query.page, 10) || 1));
    const first = (page - 1) * securityPageSize;
    const last = first + securityPageSize - 1;
    if (kind === "observaciones") {
      if (query.observacion_tipo && !Object.hasOwn(observationTypes, query.observacion_tipo)) throw httpError("Tipo de observación no válido.", 400);
      let request = supabase.from("seguridad_observaciones_tienda").select("id,tienda_id,fecha,tipo,area,observacion", { count: "exact" }).gte("fecha", `${desde}T00:00:00-05:00`).lte("fecha", `${hasta}T23:59:59.999-05:00`).order("fecha", { ascending: false }).order("id", { ascending: false });
      if (storeId) request = request.eq("tienda_id", storeId);
      if (query.observacion_tipo) request = request.eq("tipo", query.observacion_tipo);
      const result = ["1", "xlsx"].includes(query.export) ? { rows: await fetchAllReportPages(request), total: 0 } : await securityPreviewRows(request, first, last);
      const rows = result.rows.map(row => ({ id: row.id, fecha: row.fecha, tienda: storeNames.get(row.tienda_id) || "—", tipo: observationTypes[row.tipo] || row.tipo, area: securityAreas[row.area] || row.area, descripcion: row.observacion }));
      if (query.export === "xlsx") return exportSheet("Observaciones", rows, ["Fecha", "Tienda", "Tipo", "Área", "Observación"], ["fecha", "tienda", "tipo", "area", "descripcion"], desde, hasta);
      if (["1", "xlsx"].includes(query.export)) return { statusCode: 200, headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="observaciones-seguridad.csv"', "Cache-Control": "no-store" }, body: "\uFEFF" + "Fecha,Tienda,Tipo,Área,Observación\r\n" + rows.map(row => csvLine(row, ["fecha", "tienda", "tipo", "area", "descripcion"])).join("") };
      return { rows, total: result.total, stores };
    }
    if (kind === "personal") {
      let request = supabase.from("usuarios").select("id,nombres,apellidos,dni,telefono,rol,estado,tienda_id,fecha_ingreso,fecha_salida", { count: "exact" })
        .in("rol", ["seguridad", "jefe_seguridad"]).order("estado").order("nombres").order("apellidos").order("id");
      if (storeId) request = request.eq("tienda_id", storeId);
      const result = ["1", "xlsx"].includes(query.export)
        ? { rows: await fetchAllReportPages(request), total: 0 }
        : await securityPreviewRows(request, first, last);
      const rows = result.rows.map(person => ({ ...person, tienda: storeNames.get(person.tienda_id) || "—" }));
      if (["1", "xlsx"].includes(query.export)) {
        const columns = ["tienda", "nombres", "apellidos", "dni", "telefono", "rol", "estado", "fecha_ingreso", "fecha_salida"];
        const labels = ["Tienda", "Nombres", "Apellidos", "DNI", "Teléfono", "Cargo", "Estado", "Fecha de ingreso", "Fecha de salida"];
        if (query.export === "xlsx") return exportSheet("Personal", rows, labels, columns, desde, hasta);
        return { statusCode: 200, headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="personal-seguridad-${storeId || "todas"}.csv"`, "Cache-Control": "no-store" },
          body: "\uFEFF" + labels.map(label => csvLine({ label }, ["label"]).trim()).join(",") + "\r\n" + rows.map(row => csvLine(row, columns)).join("") };
      }
      return { rows, total: result.total, stores };
    }
    const requests = [];
    if (kind !== "incidencias") {
      let traffic = supabase.from("trafico_tienda").select("id,tienda_id,fecha,rango_hora,cantidad,observaciones", { count: "exact" })
        .gte("fecha", desde).lte("fecha", hasta).order("fecha", { ascending: false }).order("rango_hora", { ascending: false }).order("id", { ascending: false });
      if (storeId) traffic = traffic.eq("tienda_id", storeId);
      requests.push(["1", "xlsx"].includes(query.export) ? fetchAllReportPages(traffic).then(rows => ({ rows, total: rows.length }))
        : securityPreviewRows(traffic, kind === "todo" ? 0 : first, kind === "todo" ? page * securityPageSize - 1 : last));
    } else requests.push(Promise.resolve({ rows: [], total: 0 }));
    if (kind !== "trafico") {
      let incidents = supabase.from("incidencias").select("id,tienda_id,fecha,tipo,asunto,gravedad,estado,descripcion,incidencia_productos(cantidad,valor)", { count: "exact" })
        .or(securityIncidentFilter).gte("fecha", `${desde}T00:00:00-05:00`).lte("fecha", `${hasta}T23:59:59.999-05:00`)
        .order("fecha", { ascending: false }).order("id", { ascending: false });
      if (storeId) incidents = incidents.eq("tienda_id", storeId);
      requests.push(["1", "xlsx"].includes(query.export) ? fetchAllReportPages(incidents).then(rows => ({ rows, total: rows.length }))
        : securityPreviewRows(incidents, kind === "todo" ? 0 : first, kind === "todo" ? page * securityPageSize - 1 : last));
    } else requests.push(Promise.resolve({ rows: [], total: 0 }));
    const [trafficResult, incidentResult] = await Promise.all(requests);
    const incidents = incidentResult.rows.filter(isSecurityIncident);
    const rows = [
      ...trafficResult.rows.map(row => ({ id: `T-${row.id}`, tipo_registro: "Tráfico", fecha: row.fecha,
        tienda: storeNames.get(row.tienda_id) || "—", rango_hora: row.rango_hora, hora_evento: "",
        visitantes: Number(row.cantidad) || 0, tipo_incidencia: "", gravedad: "", estado: "Registrado",
        descripcion: row.observaciones || "", unidades_afectadas: "", valor_referencial: "",
        _sortTime: `${row.fecha}T${row.rango_hora?.slice(0, 5) || "00:00"}:00-05:00` })),
      ...incidents.map(row => ({ id: `I-${row.id}`, tipo_registro: "Incidencia", fecha: businessDate(row.fecha),
        tienda: storeNames.get(row.tienda_id) || "—", rango_hora: "", hora_evento: formatLimaTime(row.fecha), visitantes: "",
        tipo_incidencia: securityIncidentLabels[row.tipo] || humanize(row.tipo), gravedad: humanize(row.gravedad), estado: humanize(row.estado),
        descripcion: row.descripcion || "", unidades_afectadas: (row.incidencia_productos || []).reduce((n, item) => n + (Number(item.cantidad) || 0), 0),
        valor_referencial: (row.incidencia_productos || []).reduce((n, item) => n + (Number(item.valor) || 0), 0), _sortTime: row.fecha })),
    ].sort((a, b) => new Date(b._sortTime).getTime() - new Date(a._sortTime).getTime()
      || b.id[0].localeCompare(a.id[0]) || Number(b.id.slice(2)) - Number(a.id.slice(2)))
      .map(row => { const cleaned = { ...row }; delete cleaned._sortTime; return cleaned; });
    if (["1", "xlsx"].includes(query.export)) {
      if (query.export === "xlsx") return exportSheet("Seguridad", rows, securityReportLabels, securityReportColumns, desde, hasta);
      const body = "\uFEFF" + securityReportLabels.map(label => csvLine({ label }, ["label"]).trim()).join(",") + "\r\n"
        + rows.map(row => csvLine(row, securityReportColumns)).join("");
      return { statusCode: 200, headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="seguridad-${kind}-${storeId || "todas"}-${desde}-${hasta}.csv"`, "Cache-Control": "no-store" }, body };
    }
    return { rows: kind === "todo" ? rows.slice(first, last + 1) : rows, total: trafficResult.total + incidentResult.total, stores };
  }

  return { securityAdminReport };
}
