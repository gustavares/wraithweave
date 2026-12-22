import { defineConfig, type Plugin } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The game consumes the engine through its public subpaths, aliased to the
// sibling checkout's source (as Revenant does), so engine edits are live.
// `three` is deduped so the engine and the game share one copy.
const engine = fileURLToPath(new URL('../gravemind-engine/src/', import.meta.url));
const root = fileURLToPath(new URL('.', import.meta.url));

export const gravemindAlias = {
  'gravemind/core': `${engine}core/index.ts`,
  'gravemind/net': `${engine}net/index.ts`,
  'gravemind/client/webgpu': `${engine}client/webgpu.ts`,
  'gravemind/client': `${engine}client/index.ts`,
  'gravemind/server': `${engine}server/index.ts`
};

/**
 * `virtual:inline-models`: in `--mode artifact` the forge models as base64,
 * keyed by file name; otherwise null. claude.ai artifacts do not serve .glb
 * files, so the artifact build carries the models inside the script bundle.
 */
function inlineModels(enabled: boolean): Plugin {
  const id = 'virtual:inline-models';
  return {
    name: 'wraithweave-inline-models',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(resolved) {
      if (resolved !== `\0${id}`) return null;
      if (!enabled) return 'export default null;';
      const dir = join(root, 'public/models');
      const models: Record<string, string> = {};
      for (const f of readdirSync(dir)) if (f.endsWith('.glb')) models[f.slice(0, -4)] = readFileSync(join(dir, f)).toString('base64');
      return `export default ${JSON.stringify(models)};`;
    }
  };
}

export default defineConfig(({ mode }) => ({
  root,
  base: './',
  plugins: [inlineModels(mode === 'artifact' || mode === 'looks')],
  resolve: { alias: gravemindAlias, dedupe: ['three'] },
  worker: { format: 'es' },
  // `--mode looks` builds looks.html, the page that switches between looks, the same way.
  // The artifact build needs no public/ copy: its models are in the bundle.
  publicDir: mode === 'artifact' || mode === 'looks' ? false : 'public',
  build: { target: 'es2022', outDir: mode === 'artifact' ? 'dist/artifact' : mode === 'looks' ? 'dist/looks' : 'dist/game', rolldownOptions: mode === 'looks' ? { input: join(root, 'looks.html') } : {}, emptyOutDir: true, chunkSizeWarningLimit: 1800 },
  server: { host: true, port: 5190, fs: { allow: [root, engine] } },
  preview: { host: true, port: 5190 }
}));
