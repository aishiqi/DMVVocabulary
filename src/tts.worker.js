import { AutoTokenizer, StyleTextToSpeech2Model } from '@huggingface/transformers';
import { KokoroTTS, env } from 'kokoro-js';
import gpuWasm from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url';
import gpuMjs from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url';
import cpuWasm from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url';
import cpuMjs from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url';
import { PRECISIONS } from './config.js';
import { roughness } from './noise.js';

const absolute = (url) => new URL(url, self.location.href).href;
const MAX_ROUGHNESS = 1.2; // the breathiest real phrase measured 0.7

let tts;

async function speak(phonemes, voice, speed) {
  const { input_ids } = tts.tokenizer(phonemes, { truncation: true });
  const { audio, sampling_rate } = await tts.generate_from_ids(input_ids, { voice, speed });
  const rough = roughness(audio);
  // Written so that NaN (broken or silent output) fails too.
  if (!(rough < MAX_ROUGHNESS)) {
    throw Object.assign(new Error(`模型生成的是噪音，不是语音（${rough.toFixed(2)}）。`), { code: 'noise' });
  }
  return { samples: audio, rate: sampling_rate, rough };
}

const handlers = {
  async load({ device, dtype, voice, sample }) {
    const { source, optimization } = PRECISIONS.find((p) => p.id === dtype);
    env.wasmPaths = device === 'webgpu'
      ? { wasm: absolute(gpuWasm), mjs: absolute(gpuMjs) }
      : { wasm: absolute(cpuWasm), mjs: absolute(cpuMjs) };
    const options = {
      revision: source.revision,
      progress_callback: (p) => {
        if (p.status === 'progress' && p.file.endsWith('.onnx')) {
          self.postMessage({ type: 'progress', loaded: p.loaded, total: p.total });
        }
      },
    };
    const [model, tokenizer] = await Promise.all([
      StyleTextToSpeech2Model.from_pretrained(source.repo, {
        ...options,
        device,
        dtype,
        session_options: optimization ? { graphOptimizationLevel: optimization } : {},
      }),
      AutoTokenizer.from_pretrained(source.repo, options),
    ]);
    tts = new KokoroTTS(model, tokenizer);
    self.postMessage({ type: 'warming' });
    // Fetches the voice, compiles GPU shaders and proves this device produces speech, not noise.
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
      self.postMessage({ type: 'failed', id: data.id, error: err?.message ?? String(err), code: err?.code });
    }
  });
};
