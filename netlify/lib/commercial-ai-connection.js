import {decryptMetaToken} from './meta-connection.js';
export async function resolveCommercialAiKey(db,secret,env=process.env){
 const {data,error}=await db.from('commercial_ai_connection').select('key_encrypted').eq('id',true).maybeSingle();
 if(error&&!['42P01','PGRST205'].includes(error.code)&&!env.GROQ_API_KEY)throw Error('No se pudo consultar la conexión del asistente de IA.');
 if(data){try{return decryptMetaToken(data.key_encrypted,secret);}catch{throw Error('No se pudo abrir la conexión del asistente de IA.');}}
 return env.GROQ_API_KEY||null;
}
