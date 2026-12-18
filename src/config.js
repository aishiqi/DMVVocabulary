export const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

// fp16 weights only pay off on a GPU; q8 on WebGPU came out slow and distorted in testing.
export const PRECISIONS = [
  { id: 'fp32', devices: ['webgpu', 'wasm'], file: 'model.onnx', mb: 326 },
  { id: 'fp16', devices: ['webgpu'], file: 'model_fp16.onnx', mb: 163, f16: true },
  { id: 'q8', devices: ['wasm'], file: 'model_quantized.onnx', mb: 92 },
  { id: 'q4', devices: ['webgpu', 'wasm'], file: 'model_q4.onnx', mb: 305 },
  { id: 'q4f16', devices: ['webgpu'], file: 'model_q4f16.onnx', mb: 155, f16: true },
];
