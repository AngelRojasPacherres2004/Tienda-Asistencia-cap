import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import bcrypt from 'npm:bcryptjs@3.0.3';
import jwt from 'npm:jsonwebtoken@9.0.2';
import { createSecurityEdgeHandler } from './runtime.js';

// This function authenticates the existing usuarios accounts itself. The gateway
// JWT check is disabled only for this function; all private routes verify their
// app JWT and re-read live role, status, section grants and credential revision.
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('DASHBOARD_SERVICE_ROLE_KEY');
const url = Deno.env.get('SUPABASE_URL');
if (!url || !serviceKey) throw new Error('Falta la configuración del servidor de Supabase.');
const material = new TextEncoder().encode(`asiste-security-edge-session-v1:${serviceKey}`);
const signingKey = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', material)), byte => byte.toString(16).padStart(2, '0')).join('');
const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
Deno.serve(createSecurityEdgeHandler({ db, jwt, signingKey, comparePassword: bcrypt.compare }));
