let ctx;
let source;

/** Must run inside the tap handler: iOS only starts audio from a user gesture. */
export function unlock() {
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // play even with the silent switch on
  ctx ??= new AudioContext();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

export function stop() {
  if (!source) return;
  source.onended = null;
  source.stop();
  source = null;
}

export function play({ samples, rate }, onEnd) {
  stop();
  const buffer = ctx.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(samples, 0);
  source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.onended = () => { source = null; onEnd(); };
  source.start();
}
