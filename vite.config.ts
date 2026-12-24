import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
const api = process.env.SCHOLAR_API ?? 'http://127.0.0.1:4490';
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: process.env.APP_BASE_PATH ? `${process.env.APP_BASE_PATH.replace(/\/$/, '')}/` : '/',
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { proxy: { '/api': api, '/healthz': api } },
});
