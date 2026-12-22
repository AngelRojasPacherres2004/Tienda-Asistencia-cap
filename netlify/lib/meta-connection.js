import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
export function encryptMetaToken(token, secret) {
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',createHash('sha256').update(secret).digest(),iv);
  return [iv.toString('base64'),cipher.update(token,'utf8').toString('base64')+cipher.final().toString('base64'),cipher.getAuthTag().toString('base64')].join('.');
}
export function decryptMetaToken(value,secret) {
  const [iv,content,tag]=value.split('.');const cipher=createDecipheriv('aes-256-gcm',createHash('sha256').update(secret).digest(),Buffer.from(iv,'base64'));cipher.setAuthTag(Buffer.from(tag,'base64'));
  return cipher.update(Buffer.from(content,'base64'),'binary','utf8')+cipher.final('utf8');
}
export async function resolveMetaConnection(db,secret,env=process.env) {
  const {data,error}=await db.from('marketing_meta_connection').select('*').eq('id',true).maybeSingle();
  if(error && !['42P01','PGRST205'].includes(error.code))throw new Error('No se pudo consultar la conexión con Meta.');
  return {token:data?decryptMetaToken(data.token_encrypted,secret):env.META_ACCESS_TOKEN,pageId:data?.page_id||env.META_PAGE_ID,accountId:data?.ad_account_id||env.META_AD_ACCOUNT_ID,updatedAt:data?.updated_at||null};
}
