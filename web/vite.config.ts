import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    // In development the web app talks to the API server. With HTTPS on, that is https://localhost:8443.
    proxy: {
      '/api': { target: process.env.API_URL ?? 'https://localhost:8443', changeOrigin: false, secure: false },
      '/ca.crt': { target: process.env.API_URL ?? 'https://localhost:8443', secure: false },
    },
  },
  build: { outDir: 'dist', sourcemap: true },
});
