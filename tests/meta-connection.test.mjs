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
