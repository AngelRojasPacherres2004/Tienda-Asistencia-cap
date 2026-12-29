import assert from 'node:assert/strict';
import test from 'node:test';
import {mergeReportVideos} from '../shared/tiktok-ads-report.js';
const url='https://www.tiktok.com/@almacenderemates/video/1234567890123456789';
const report={level:'ads',rows:[{id:'1885857557705810',metrics:{spend:14}}]};
test('incluye videos por ID exacto sin modificar gastos ni el reporte original',()=>{
 const result=mergeReportVideos(report,[['ID del anuncio','URL del video'],['1885857557705810',url]]);
 assert.equal(result.rows[0].videoUrl,url);assert.equal(result.rows[0].metrics.spend,14);assert.equal(report.rows[0].videoUrl,undefined);
});
test('rechaza IDs ajenos, repetidos, enlaces inválidos y conflictos',()=>{
 for(const rows of [[['99',url]],[['1885857557705810',url],['1885857557705810',url]],[['1885857557705810','https://example.com']]])
  assert.throws(()=>mergeReportVideos(report,[['ID del anuncio','URL del video'],...rows]));
 assert.throws(()=>mergeReportVideos({...report,level:'campaigns'},[['ID del anuncio','URL del video'],['1885857557705810',url]]));
});
