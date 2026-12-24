import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Fixed names, so an update replaces files instead of adding new ones.
  build: { outDir: '../dist/web', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 1500, rollupOptions: { output: { entryFileNames: 'assets/app.js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' } } },
  // npm start in one terminal, then "npx vite web" in another to work on the screens.
  server: { proxy: { '/api': { target: 'http://127.0.0.1:4400', changeOrigin: true, configure: (p) => p.on('proxyReq', (r) => r.removeHeader('origin')) } } },
});
