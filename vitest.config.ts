import { defineConfig } from 'vitest/config';
import { gravemindAlias } from './vite.config.ts';

export default defineConfig({
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
  resolve: { alias: gravemindAlias, dedupe: ['three'] }
});
