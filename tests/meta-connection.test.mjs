import test from 'node:test';import assert from 'node:assert/strict';
import {encryptMetaToken,decryptMetaToken} from '../netlify/lib/meta-connection.js';
import {allowsSectionRequest} from '../shared/section-api-access.js';
test('token guardado cifrado, autenticado y dependiente de la clave del servidor',()=>{
 const token='EAA'+'a'.repeat(200),encrypted=encryptMetaToken(token,'server-secret');assert.ok(!encrypted.includes(token));assert.equal(decryptMetaToken(encrypted,'server-secret'),token);assert.throws(()=>decryptMetaToken(encrypted,'other-secret'));assert.notEqual(encryptMetaToken(token,'server-secret'),encrypted);
});
test('solo la sección de ajustes permite modificar la conexión',()=>{
 assert.equal(allowsSectionRequest({rol:'marketing',secciones_permitidas:['marketing-ajustes']},'PUT','/marketing/meta-settings'),true);
 assert.equal(allowsSectionRequest({rol:'marketing',secciones_permitidas:['marketing-seguidores']},'PUT','/marketing/meta-settings'),false);
});

test('conexion compartida conserva pagina y cuenta sin depender de variables locales',async()=>{
 const {resolveMetaConnection}=await import('../netlify/lib/meta-connection.js');
 const encrypted=encryptMetaToken('test-private-token','secret');
 const db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{token_encrypted:encrypted,page_id:'123',ad_account_id:'act_456'}})})})})};
 const c=await resolveMetaConnection(db,'secret',{});assert.equal(c.pageId,'123');assert.equal(c.accountId,'act_456');assert.equal(c.token,'test-private-token');
});
test('pagina ausente al validar Meta no produce un error falso de Supabase',async()=>{
 const {fetchFacebookInsights}=await import('../netlify/lib/facebook-insights.js');await assert.rejects(fetchFacebookInsights(null,null,()=>{throw Error('No consultar');},{token:'private'}),/página de Facebook/);
});
