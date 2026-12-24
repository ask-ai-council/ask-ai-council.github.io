import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { '@supabase/realtime-js': fileURLToPath(new URL('./src/no-realtime.ts', import.meta.url)) } },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1000 },
});
