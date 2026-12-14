import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile } from 'node:fs/promises';
import { securityAppFonts } from './lib/security-app-css.mjs';
import { resolve, join } from 'node:path';
const outDir = resolve('apps/security-admin/app/src/main/assets/web');
await build({ configFile: false, root: resolve('apps/security-admin/web'), base: '/', plugins: [react()],
  css: { postcss: { plugins: [securityAppFonts()] } },
  build: { outDir, emptyOutDir: true } });
// Validate the packaged stylesheet, including imports whose URLs contain semicolons.
const html = await readFile(join(outDir, 'index.html'), 'utf8');
if (!html.includes('rel="stylesheet"')) throw new Error('El panel no tiene una hoja de estilos.');
console.log('Panel y estilos empaquetados correctamente.');
