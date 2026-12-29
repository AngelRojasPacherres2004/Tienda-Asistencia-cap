import test from 'node:test';import assert from 'node:assert/strict';
import {reportPerformance} from '../shared/tiktok-ads-report.js';
test('métricas del anuncio mayorista conservan denominadores y unidades',()=>{
 const m=reportPerformance({spend:135.70,impressions:55904,clicks:303,reach:null,conversions:0});
 assert.ok(Math.abs(m.ctr-303/55904*100)<1e-10);assert.ok(Math.abs(m.cpc-135.7/303)<1e-10);assert.ok(Math.abs(m.cpm-135.7/55904*1000)<1e-10);assert.equal(m.frequency,null);assert.equal(m.cpa,null);
});
test('no inventa alcance ni divide entre cero y preserva tasas cero reales',()=>{
 const m=reportPerformance({spend:0,impressions:100,clicks:0,reach:50,conversions:0});assert.equal(m.ctr,0);assert.equal(m.cpm,0);assert.equal(m.cpc,null);assert.equal(m.frequency,2);assert.equal(m.cpa,null);
 assert.deepEqual(reportPerformance(),{ctr:null,cpc:null,cpm:null,frequency:null,cpa:null});
});
