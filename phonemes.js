import { KokoroTTS } from 'kokoro-js';

/**
 * Turns English into Kokoro's phonemes at build time, using kokoro-js's own text
 * handling. The espeak library it relies on hangs in iOS Safari, so the app never
 * runs it on the phone.
 */
export async function phonemize(text) {
  const run = async (voice) => {
    let phonemes;
    const tokenizer = (p) => { phonemes = p; return { input_ids: null }; };
    const tts = new KokoroTTS(null, tokenizer);
    tts.generate_from_ids = async () => {}; // only the text step is needed
    await tts.generate(text, { voice });
    if (!phonemes) throw new Error(`No phonemes for "${text}"`);
    return phonemes;
  };
  return { us: await run('af_heart'), gb: await run('bf_emma') };
}
