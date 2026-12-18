let ctx;
let source;
let keepAlive;

/** Must run inside the tap handler: iOS only starts audio from a user gesture. */
export function unlock() {
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // play even with the silent switch on
  if (ctx?.state === 'closed') ctx = null;
  ctx ??= new AudioContext();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  // A silent sound holds the audio open while the model works, or iOS may suspend it before there is
  // anything to play.
  if (!keepAlive) {
    keepAlive = ctx.createBufferSource();
    keepAlive.buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    keepAlive.loop = true;
    keepAlive.connect(ctx.destination);
    keepAlive.start();
  }
}

/** Lets iOS release the audio hardware once nothing is being made or played. */
export function idle() {
  keepAlive?.stop();
  keepAlive = null;
}

export function stop() {
  if (!source) return;
  source.onended = null;
  source.stop();
  source = null;
}

export async function play({ samples, rate }, onEnd) {
  stop();
  if (ctx.state !== 'running') {
    await Promise.race([ctx.resume(), new Promise((r) => { setTimeout(r, 1000); })]);
    if (ctx.state !== 'running') {
      ctx.close().catch(() => {});
      ctx = null;
      keepAlive = null;
      throw new Error('iPhone 暂停了声音，请再点一次喇叭。');
    }
  }
  const buffer = ctx.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(samples, 0);
  source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.onended = () => { source = null; onEnd(); };
  source.start();
}

export const state = () => ctx?.state ?? 'none';
