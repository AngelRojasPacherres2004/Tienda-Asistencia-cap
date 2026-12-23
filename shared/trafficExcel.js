import { formatExcelWorkbook } from './excelPresentation.js';

export function populateTrafficWorkbook(book, { records, dates, hours, scopeName }) {
  const orderedDates = [...new Set(dates)].sort();
  const rows = records.filter(row => orderedDates.includes(row.fecha));
  const storeName = row => row.tiendas?.nombre || `Tienda ${row.tienda_id}`;
  const total = rows.reduce((sum, row) => sum + Number(row.cantidad || 0), 0);
  const summary = book.addWorksheet('Resumen');
  summary.addRows([['Concepto', 'Valor'], ['Alcance', scopeName || 'Tiendas del filtro aplicado'],
    ['Desde', orderedDates[0] || ''], ['Hasta', orderedDates.at(-1) || ''],
    ['Tráfico registrado', total], ['Días del período', orderedDates.length],
    ['Registros', rows.length], ['Nota', 'Solo incluye los datos y filtros visibles al descargar. Un cero sin registros no acredita ausencia de visitantes.']]);
  const detail = book.addWorksheet('Detalle');
  detail.addRow(['Fecha', 'Tienda', 'Horario', 'Visitantes', 'Observación', 'Horario original']);
  rows.forEach(row => detail.addRow([row.fecha, storeName(row), hours.includes(row.rango_hora) ? row.rango_hora : 'Sin horario válido', Number(row.cantidad || 0), row.observaciones || '', row.rango_hora || 'Sin horario']));
  formatExcelWorkbook(book);
  const options = book.addWorksheet('Filtros', { state: 'veryHidden' });
  const stores = [...new Set(rows.map(storeName))].sort();
  options.addRows([['Todas las tiendas'], ...stores.map(name => [name])]);
  book.definedNames.add(`'Filtros'!$A$1:$A$${stores.length + 1}`, 'TiendasTrafico');
  const matrix = book.addWorksheet('Matriz de tráfico');
  if (!orderedDates.length) {
    matrix.addRow(['Sin registros para los filtros seleccionados.']);
    matrix.getColumn(1).width = 65;
    return { total, recordCount: rows.length };
  }
  matrix.addRow(['Matriz de tráfico por hora']);
  matrix.addRow(['Alcance', scopeName || 'Tiendas del filtro aplicado']);
  matrix.addRow(['Seleccionar tienda', 'Todas las tiendas']);
  matrix.getCell('B3').dataValidation = { type: 'list', allowBlank: false, formulae: ['TiendasTrafico'] };
  matrix.addRow(['Seleccione una tienda en B3. La matriz se recalcula al abrir en Excel.']);
  matrix.addRow(['Horario', ...orderedDates.map(date => new Date(`${date}T00:00:00Z`)), 'Total']);
  const allHours = [...hours, ...(rows.some(row => !hours.includes(row.rango_hora)) ? ['Sin horario válido'] : [])];
  const end = Math.max(2, detail.rowCount);
  for (const [index, hour] of allHours.entries()) {
    const rowNumber = index + 6;
    matrix.getCell(rowNumber, 1).value = hour;
    orderedDates.forEach((date, dateIndex) => {
      const col = matrix.getColumn(dateIndex + 2).letter;
      const validHour = hour === 'Sin horario válido' ? null : hour;
      const matching = rows.filter(row => row.fecha === date && (validHour ? row.rango_hora === hour : !hours.includes(row.rango_hora)));
      const result = matching.reduce((sum, row) => sum + Number(row.cantidad || 0), 0);
      matrix.getCell(rowNumber, dateIndex + 2).value = { formula: `IF($B$3="Todas las tiendas",SUMIFS(Detalle!$D$2:$D$${end},Detalle!$A$2:$A$${end},${col}$5,Detalle!$C$2:$C$${end},$A${rowNumber}),SUMIFS(Detalle!$D$2:$D$${end},Detalle!$A$2:$A$${end},${col}$5,Detalle!$C$2:$C$${end},$A${rowNumber},Detalle!$B$2:$B$${end},$B$3))`, result };
    });
    matrix.getCell(rowNumber, orderedDates.length + 2).value = { formula: `SUM(B${rowNumber}:${matrix.getColumn(orderedDates.length + 1).letter}${rowNumber})` };
  }
  const last = allHours.length + 5, totalRow = last + 1;
  matrix.getCell(totalRow, 1).value = 'Total por día';
  for (let col = 2; col <= orderedDates.length + 2; col++) {
    const letter = matrix.getColumn(col).letter;
    matrix.getCell(totalRow, col).value = { formula: `SUM(${letter}6:${letter}${last})` };
  }
  matrix.getColumn(1).width = 25;
  for (let col = 2; col <= orderedDates.length + 2; col++) matrix.getColumn(col).width = 16;
  matrix.views = [{ state: 'frozen', xSplit: 1, ySplit: 5, showGridLines: false }];
  matrix.eachRow(row => { row.height = 25; row.eachCell(cell => { cell.font = { name: 'Aptos', size: 11 }; cell.alignment = { vertical: 'middle', horizontal: 'center' }; if (cell.row >= 6) cell.numFmt = '#,##0'; }); });
  orderedDates.forEach((_, index) => { matrix.getCell(5, index + 2).numFmt = 'dd/mm/yyyy'; });
  [5, totalRow].forEach(index => matrix.getRow(index).eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173F68' } }; cell.font = { name: 'Aptos', size: 11, bold: true, color: { argb: 'FFFFFFFF' } }; }));
  if (orderedDates.length) matrix.addConditionalFormatting({ ref: `B6:${matrix.getColumn(orderedDates.length + 1).letter}${last}`, rules: [{ type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'percentile', value: 50 }, { type: 'max' }], color: [{ argb: 'FFE6F1FF' }, { argb: 'FFFFE5A3' }, { argb: 'FFF08070' }] }] });
  matrix.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  book.calcProperties.fullCalcOnLoad = true;
  return { total, recordCount: rows.length };
}
