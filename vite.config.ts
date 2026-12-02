import { defineConfig } from 'vite';

// Deploy base path: '/' for Vercel, '/<repo>/' for GitHub Pages.
// Example: VITE_BASE=/cascade-city/ npm run build
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 1200,
  },
  server: { port: 5173 },
});
