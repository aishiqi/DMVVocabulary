import { PRECISIONS } from './config.js';

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
export const save = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
};
export const load = read;

/* Spoken clips, kept in the Cache API as 16-bit PCM. */
const CLIPS = 'spoken-clips-v2';
const clipUrl = (key) => new URL(`./__clip/${encodeURIComponent(key)}`, location.href).href;

export async function getClip(key) {
  try {
    const hit = await (await caches.open(CLIPS)).match(clipUrl(key));
    if (!hit) return null;
    const pcm = new Int16Array(await hit.arrayBuffer());
    return { samples: Float32Array.from(pcm, (v) => v / 32768), rate: Number(hit.headers.get('x-rate')) };
  } catch { return null; }
}

export async function putClip(key, { samples, rate }) {
  try {
    const pcm = Int16Array.from(samples, (v) => Math.max(-1, Math.min(1, v)) * 32767);
    await (await caches.open(CLIPS)).put(clipUrl(key), new Response(pcm, { headers: { 'x-rate': String(rate) } }));
  } catch { /* storage full: playback still works */ }
}

export const clearClips = () => caches.delete(CLIPS);

/* Model files, cached by transformers.js and kokoro-js. */
const MODEL_CACHES = ['transformers-cache', 'kokoro-voices'];

const isFile = (url, p) => url.includes(p.source.repo) && url.endsWith(`/${p.file}`);

export async function downloadedPrecisions() {
  try {
    const urls = (await (await caches.open(MODEL_CACHES[0])).keys()).map((r) => r.url);
    return PRECISIONS.filter((p) => urls.some((u) => isFile(u, p))).map((p) => p.id);
  } catch { return []; }
}

export const deleteModels = () => Promise.all(MODEL_CACHES.map((c) => caches.delete(c)));

/** Frees space taken by models this version no longer uses, and by clips the broken fp16 model made. */
export async function removeOutdated() {
  try {
    await caches.delete('spoken-clips-v1');
    const cache = await caches.open(MODEL_CACHES[0]);
    for (const request of await cache.keys()) {
      if (request.url.endsWith('.onnx') && !PRECISIONS.some((p) => isFile(request.url, p))) await cache.delete(request);
    }
  } catch { /* nothing to clean */ }
}
