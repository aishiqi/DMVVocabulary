/** Runs Kokoro in a worker so the list stays responsive while it thinks. */
export class Engine {
  constructor() { this.reset(); }

  reset() {
    this.worker?.terminate();
    this.pending?.forEach(({ reject }) => reject(new Error('Cancelled')));
    this.worker = null;
    this.pending = new Map();
    this.config = null; // "device:dtype" once ready
    this.loading = null;
    this.nextId = 1;
  }

  call(type, payload) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, ...payload });
    });
  }

  load({ device, dtype, voice, sample }, onProgress) {
    const config = `${device}:${dtype}`;
    if (this.config === config) return Promise.resolve();
    if (this.loading?.config === config) return this.loading.promise;
    this.reset();

    const worker = new Worker(new URL('./tts.worker.js', import.meta.url), { type: 'module' });
    this.worker = worker;
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress' || data.type === 'warming') return onProgress?.(data);
      const job = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.type === 'done') job?.resolve(data.result);
      else job?.reject(Object.assign(new Error(data.error), { code: data.code }));
    };
    worker.onerror = (e) => {
      const { pending } = this;
      this.pending = new Map();
      pending.forEach(({ reject }) => reject(new Error(e.message || '语音引擎已停止。')));
      this.reset();
    };

    const promise = this.call('load', { device, dtype, voice, sample }).then(
      () => { this.config = config; this.loading = null; },
      (err) => { if (this.worker === worker) this.reset(); throw err; },
    );
    this.loading = { config, promise };
    return promise;
  }

  speak(phonemes, voice, speed) { return this.call('speak', { phonemes, voice, speed }); }
}
