// De webpagina van Aanvoer. Zij gebruikt de vormgeving van Scholar (src/ui.tsx, src/thema) en komt in het image scholar-aanvoer.
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const map = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  root: map('web'), publicDir: map('web/public'), base: './', plugins: [react(), tailwindcss()], resolve: { dedupe: ['react', 'react-dom'] },
  build: { outDir: map('dist'), emptyOutDir: true },
  server: { host: '127.0.0.1', port: 5495, strictPort: true, proxy: { '/api': process.env.AANVOER_API ?? 'http://127.0.0.1:4498' }, fs: { allow: [map('..')] } },
});
