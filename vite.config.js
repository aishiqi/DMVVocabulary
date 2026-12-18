import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseWords, speakable } from './src/words.js';
import { phonemize } from './phonemes.js';

// Builds words.json (list, translations, phonemes) from words.txt.
async function wordsJson() {
  const words = [];
  for (const { en, zh } of parseWords(readFileSync('words.txt', 'utf8'))) {
    words.push({ en, zh, say: await phonemize(speakable(en)) });
  }
  if (!words.length) throw new Error('words.txt has no entries');
  return JSON.stringify({ sample: await phonemize('Turn left at the next street.'), words });
}

const wordsFile = {
  name: 'words-file',
  configureServer(server) {
    server.middlewares.use('/words.json', async (_req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(await wordsJson());
    });
  },
  async generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'words.json', source: await wordsJson() });
  },
};

export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16)) },
  plugins: [wordsFile],
  resolve: { alias: { phonemizer: fileURLToPath(new URL('./src/no-phonemizer.js', import.meta.url)) } },
  worker: { format: 'es' },
  build: { target: 'safari16.4', assetsInlineLimit: 0 },
});
