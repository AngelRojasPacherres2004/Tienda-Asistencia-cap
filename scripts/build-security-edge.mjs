import { build } from 'esbuild';
await build({ entryPoints: ['supabase/functions/security-admin/handler.js'], outfile: 'supabase/functions/security-admin/runtime.js',
  bundle: true, platform: 'neutral', format: 'esm', target: 'es2022', legalComments: 'none', external: ['node:*','npm:*'] });
console.log('Edge Function de Seguridad preparada.');
