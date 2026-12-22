import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
  },
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: false,
      },
      '/skill.md': {
        target: 'http://localhost:3001',
        changeOrigin: false,
      },
      '/cli.mjs': {
        target: 'http://localhost:3001',
        changeOrigin: false,
      },
    },
  },
});
