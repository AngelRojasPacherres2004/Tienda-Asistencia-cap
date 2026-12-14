// Shared presentation for application exports; never insert rows in import templates.
export function formatExcelWorkbook(workbook) {
  workbook.creator ||= 'Asiste';
  for (const sheet of workbook.worksheets) {
    if (sheet.state === 'hidden' || sheet.state === 'veryHidden') continue;
    if (sheet.name === 'Matriz de tráfico') continue;
    const headerIndex = sheet.getRow(1).actualCellCount ? 1 : sheet.getRow(5).actualCellCount ? 5 : 1;
    const header = sheet.getRow(headerIndex);
    const labels = [];
    header.eachCell((cell, index) => { labels[index] = String(cell.text || '').toLowerCase(); });
    sheet.columns.forEach((column, index) => {
      let width = Math.max(/fecha|date/.test(labels[index + 1] || '') ? 20 : 14, (labels[index + 1] || '').length + 3);
      column.eachCell({ includeEmpty: false }, cell => {
        const text = cell.value instanceof Date ? (cell.numFmt?.includes('hh') ? '00/00/0000 00:00' : '00/00/0000') : String(cell.text || '');
        if (!cell.isMerged && cell.row >= headerIndex) width = Math.max(width, ...text.split('\n').map(line => Math.min(line.length + 2, 55)));
      });
      column.width = Math.min(55, Math.max(column.width || 0, width));
    });
    sheet.eachRow((row, number) => {
      let lines = 1;
      row.eachCell((cell, col) => {
        if (cell.isMerged && cell.master.address !== cell.address) return;
        cell.font = { ...cell.font, name: 'Aptos', size: number < headerIndex && cell.font?.size > 10 ? cell.font.size : 10 };
        const label = labels[col] || '';
        if (number > headerIndex) {
          if (typeof cell.value === 'string' && /fecha|date/.test(label) && /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(cell.value)) {
            const timestamp = cell.value.includes('T');
            const date = new Date(timestamp ? cell.value : cell.value + 'T00:00:00Z');
            if (!Number.isNaN(date.getTime())) { cell.value = new Date(date.getTime() - (timestamp ? 5 * 3600000 : 0)); cell.numFmt = timestamp ? 'dd/mm/yyyy hh:mm' : 'dd/mm/yyyy'; }
          }
          if (typeof cell.value === 'number' && (!cell.numFmt || cell.numFmt === 'General')) cell.numFmt = /valor|precio|venta|presupuesto|importe|monto|costo|meta|cuota/.test(label) ? '"S/ "#,##0.00;[Red]("S/ "#,##0.00)' : Number.isInteger(cell.value) ? '#,##0' : '#,##0.00';
          if (/dni|tel[eé]fono|c[oó]digo|documento|placa/.test(label) && typeof cell.value === 'string') cell.numFmt = '@';
          cell.alignment = { ...cell.alignment, vertical: 'middle', wrapText: true, horizontal: typeof cell.value === 'number' ? 'right' : 'left' };
          if (!cell.fill?.fgColor && headerIndex === 1) cell.fill = { type:'pattern', pattern:'solid', fgColor:{argb:number%2===0?'FFF2F6FA':'FFFFFFFF'} };
        }
        const width = sheet.getColumn(col).width || 15;
        const display = cell.value instanceof Date ? (cell.numFmt?.includes('hh') ? '00/00/0000 00:00' : '00/00/0000') : String(cell.text || '');
        lines = Math.max(lines, ...display.split('\n').map(text => Math.max(1, Math.ceil(text.length / Math.max(8, width - 3)))));
      });
      row.height = Math.min(409, Math.max(number === headerIndex ? 30 : 20, lines * 15 + 6));
    });
    header.eachCell(cell => { cell.font = {name:'Aptos',size:10,bold:true,color:{argb:'FFFFFFFF'}}; cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF173F68'}};cell.alignment={vertical:'middle',horizontal:'center',wrapText:true}; });
    const view = sheet.views?.[0] || {};
    sheet.views = [{ ...view, state:'frozen', ySplit:Math.max(view.ySplit || 0, headerIndex), showGridLines:false }];
    if (!sheet.autoFilter && sheet.columnCount > 1) sheet.autoFilter={from:{row:headerIndex,column:1},to:{row:headerIndex,column:sheet.columnCount}};
    sheet.pageSetup={...sheet.pageSetup,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:`${headerIndex}:${headerIndex}`,margins:{left:.25,right:.25,top:.4,bottom:.4,header:.15,footer:.15}};
    sheet.headerFooter={...sheet.headerFooter,oddFooter:'&LAsiste&R Página &P de &N'};
  }
  return workbook;
}
