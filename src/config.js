const OFFICIAL = { repo: 'onnx-community/Kokoro-82M-v1.0-ONNX', revision: 'main' };

/**
 * The official fp16 weights overflow on WebGPU and come out as noise on iPhone. This copy has the same
 * weights but runs the overflowing steps in fp32. It must be loaded with "basic" graph optimization, or
 * the runtime merges those steps back into fp16.
 * https://huggingface.co/tituslhy/Kokoro-82M-v1.0-ONNX-webgpu
 */
const PATCHED = { repo: 'tituslhy/Kokoro-82M-v1.0-ONNX-webgpu', revision: 'c9a7662570556940338059a3daa9f6b7cad61148' };

export const PRECISIONS = [
  { id: 'fp16', devices: ['webgpu'], file: 'model_fp16.onnx', mb: 172, f16: true, source: PATCHED, optimization: 'basic' },
  { id: 'fp32', devices: ['webgpu', 'wasm'], file: 'model.onnx', mb: 326, source: OFFICIAL },
  { id: 'q8', devices: ['wasm'], file: 'model_quantized.onnx', mb: 92, source: OFFICIAL },
];
