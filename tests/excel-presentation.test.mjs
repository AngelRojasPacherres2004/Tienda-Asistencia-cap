import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {formatExcelWorkbook} from '../shared/excelPresentation.js';
test('exports preserve values, templates and formats through an XLSX round trip',async()=>{
 const wb=new ExcelJS.Workbook();const s=wb.addWorksheet('Registros');s.columns=[{header:'Fecha',key:'date'},{header:'DNI',key:'dni'},{header:'Observación',key:'text'},{header:'Valor (S/)',key:'value'}];s.addRow({date:'2026-12-14',dni:'00123456',text:'Texto largo '.repeat(30)+'\nSegunda línea',value:-1250.25});s.getCell('D3').value={formula:'D2',result:-1250.25};s.getCell('B4').dataValidation={type:'list',formulae:['"A,B"']};const hidden=wb.addWorksheet('Listas');hidden.state='veryHidden';hidden.addRow(['A','B']);
 formatExcelWorkbook(wb);const reopened=new ExcelJS.Workbook();await reopened.xlsx.load(await wb.xlsx.writeBuffer());const sheet=reopened.getWorksheet('Registros');assert.equal(sheet.getCell('B2').value,'00123456');assert.equal(sheet.getCell('D2').value,-1250.25);assert.equal(sheet.getCell('D3').formula,'D2');assert.ok(sheet.getCell('A2').value instanceof Date);assert.equal(sheet.getCell('A2').text.includes('2026'),true);assert.ok(sheet.getRow(2).height>24);assert.ok(sheet.getColumn(3).width<=55);assert.equal(sheet.views[0].ySplit,1);assert.equal(sheet.getCell('B4').dataValidation.type,'list');assert.equal(reopened.getWorksheet('Listas').state,'veryHidden');assert.equal(sheet.getRow(1).getCell(1).value,'Fecha');
});
