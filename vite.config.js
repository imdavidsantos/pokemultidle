import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  // o maior pedaço é o pokedex.json, que só carrega quando é usado; o app lê os arquivos do disco
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
});
