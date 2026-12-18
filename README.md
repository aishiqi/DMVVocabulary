# DMV Vocabulary

California DMV road test words and instructions in English and Chinese, made for iPhone Safari. Tap a speaker button to hear the English, spoken by [Kokoro 82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) running on your device's GPU through WebGPU.

**Open it: https://aishiqi.github.io/DMVVocabulary/**

## Using it

- **隐藏翻译 / 显示翻译** (top left) toggles the translations.
- **显示已隐藏** puts a check in front of every row. Checked rows turn gray, and disappear when you tap **隐藏已勾选**.
- **设置** (Settings) (top right) downloads the model and sets GPU or CPU, precision, voice and speed.

Phonemes are worked out when the site is built, because the espeak library hangs in iOS Safari.

GPU speech on iPhone needs iOS 26 or later. Other devices fall back to the CPU, which is slower. The GPU uses [a patched fp16 copy](https://huggingface.co/tituslhy/Kokoro-82M-v1.0-ONNX-webgpu) of the model, because the official one overflows into noise on some GPUs. Every phrase is checked for noise before it plays, and the app switches to the CPU if it finds any.

## Changing the words

Edit `words.txt` and push to `main`; the site redeploys itself. Two formats work:

```
Brake — 刹车

Start the engine.
启动发动机。
```

## Development

```
npm install
npm run dev
```
