// Publica únicamente el paquete cifrado de la cuenta ya autorizada.
import {readFile} from 'node:fs/promises';
import {loadEnvFile} from 'node:process';
import {createClient} from '@supabase/supabase-js';
import {encryptMetaToken,decryptMetaToken} from '../netlify/lib/meta-connection.js';
loadEnvFile('.env.tiktok.local');
const secret=process.env.JWT_SECRET;
if(!secret)throw new Error('Falta la clave de cifrado del proyecto.');
const local=JSON.parse(await readFile('.etl_work/tiktok-connection.json','utf8'));
const token=JSON.parse(decryptMetaToken(local.token_encrypted,secret));
const obtained=Date.parse(local.fetchedAt);
if(!Number.isFinite(obtained)||!Number.isFinite(token.expires_in)||!Number.isFinite(token.refresh_expires_in)||token.open_id!==local.profile.id)throw new Error('La autorización local no es válida.');
const connection={clientKey:process.env.TIKTOK_CLIENT_KEY,clientSecret:process.env.TIKTOK_CLIENT_SECRET,
  accessToken:token.access_token,refreshToken:token.refresh_token,scope:token.scope,openId:token.open_id,
  expiresAt:obtained+token.expires_in*1000,refreshExpiresAt:obtained+token.refresh_expires_in*1000};
if(!connection.clientKey||!connection.clientSecret||!connection.accessToken||!connection.refreshToken)throw new Error('La conexión está incompleta.');
const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const {data:existing,error:readError}=await db.from('marketing_tiktok_connection').select('account_id').eq('id',true).maybeSingle();
if(readError)throw new Error('No se pudo consultar el destino de TikTok. Aplica primero la migración.');
if(existing&&existing.account_id!==connection.openId)throw new Error('Hay otra cuenta conectada. No se reemplazó.');
const {error}=await db.from('marketing_tiktok_connection').upsert({id:true,account_id:connection.openId,
  connection_encrypted:encryptMetaToken(JSON.stringify(connection),secret),updated_at:new Date().toISOString(),refresh_lock_id:null,refresh_locked_until:null});
if(error)throw new Error('No se pudo guardar la conexión cifrada de TikTok.');
console.log('Conexión de TikTok guardada cifrada en Supabase. No se publicaron credenciales.');
