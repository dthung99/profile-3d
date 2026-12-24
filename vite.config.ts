import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths: works on GitHub Pages (/repo-name/) and S3 alike.
  base: './',
  server: { port: 28019, strictPort: true },
  preview: { port: 28019, strictPort: true },
});
