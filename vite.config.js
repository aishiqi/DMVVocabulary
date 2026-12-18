import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// words.txt lives in the repo root so it is easy to edit; serve and ship it as-is.
const wordsFile = {
  name: 'words-file',
  configureServer(server) {
    server.middlewares.use('/words.txt', (_req, res) => {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(readFileSync('words.txt'));
    });
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'words.txt', source: readFileSync('words.txt') });
  },
};

export default defineConfig({
  base: './',
  plugins: [wordsFile],
  worker: { format: 'es' },
  build: { target: 'safari16.4', assetsInlineLimit: 0 },
});
