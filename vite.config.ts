import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import wasm from 'vite-plugin-wasm';

/** Stamp the service worker (public/sw.js) with a hash of the whole build: any change = a fresh cache. */
function swVersion(): Plugin {
  let outDir = 'dist';
  return {
    name: 'sw-version',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      const sw = join(outDir, 'sw.js');
      const hash = createHash('sha256');
      const walk = (dir: string) => {
        for (const f of readdirSync(dir).sort()) {
          const p = join(dir, f);
          if (statSync(p).isDirectory()) walk(p);
          else if (p !== sw) hash.update(f).update(readFileSync(p));
        }
      };
      walk(outDir);
      const version = hash.digest('hex').slice(0, 12);
      writeFileSync(sw, readFileSync(sw, 'utf8').replace('__VERSION__', version));
    },
  };
}

export default defineConfig({
  // Relative asset paths: works on GitHub Pages (/repo-name/) and S3 alike.
  base: './',
  // Rapier's physics WASM ships as its own file instead of base64 inside the JS (smaller, compiles while it downloads).
  plugins: [wasm(), swVersion()],
  server: { port: 28019, strictPort: true },
  preview: { port: 28019, strictPort: true },
});
