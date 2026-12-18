import { KokoroTTS, env } from 'kokoro-js';
import wasmUrl from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url';
import mjsUrl from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url';
import { MODEL_ID } from './config.js';

env.wasmPaths = {
  wasm: new URL(wasmUrl, self.location.href).href,
  mjs: new URL(mjsUrl, self.location.href).href,
};

let tts;

async function speak(phonemes, voice, speed) {
  const { input_ids } = tts.tokenizer(phonemes, { truncation: true });
  const { audio, sampling_rate } = await tts.generate_from_ids(input_ids, { voice, speed });
  let peak = 0;
  for (const s of audio) {
    if (Number.isNaN(s)) { peak = 0; break; }
    peak = Math.max(peak, Math.abs(s));
  }
  if (peak < 0.005) throw new Error('The model produced no usable sound. Try a different precision.');
  return { samples: audio, rate: sampling_rate };
}

const handlers = {
  async load({ device, dtype, voice, sample }) {
    tts = await KokoroTTS.from_pretrained(MODEL_ID, {
      device,
      dtype,
      progress_callback: (p) => {
        if (p.status === 'progress' && p.file.endsWith('.onnx')) {
          self.postMessage({ type: 'progress', loaded: p.loaded, total: p.total });
        }
      },
    });
    self.postMessage({ type: 'warming' });
    // Fetches the voice, compiles GPU shaders and proves this precision works here.
    await speak(sample, voice, 1);
  },
  speak: ({ phonemes, voice, speed }) => speak(phonemes, voice, speed),
};

// The model handles one request at a time.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      const result = await handlers[data.type](data);
      self.postMessage({ type: 'done', id: data.id, result }, result ? [result.samples.buffer] : []);
    } catch (err) {
      self.postMessage({ type: 'failed', id: data.id, error: err?.message ?? String(err) });
    }
  });
};
