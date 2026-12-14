import { defineConfig } from 'vite';

export default defineConfig({
  // relative base so the build works on GitHub Pages (/<repo>/) and any static host
  base: './',
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  server: { port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
