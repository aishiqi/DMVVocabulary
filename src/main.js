import { PRECISIONS } from './config.js';
import { VOICES } from './voices.js';
import { Engine } from './engine.js';
import * as player from './player.js';
import { load, save, getClip, putClip, clearClips, downloadedPrecisions, deleteModels } from './store.js';

const $ = (id) => document.getElementById(id);
const ui = {
  list: $('list'), count: $('count'), empty: $('empty'), toast: $('toast'),
  translation: $('toggle-translation'), hidden: $('toggle-hidden'),
  settings: $('settings'), device: $('device'), dtype: $('dtype'), autoload: $('autoload'),
  note: $('model-note'), download: $('download'), progress: $('progress'), status: $('model-status'),
  voice: $('voice'), speed: $('speed'), speedOut: $('speed-out'), preview: $('preview'),
};
const engine = new Engine();

// navigator.gpu can exist without a usable GPU behind it, so ask for one.
const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
const hasGpu = !!adapter;
const hasF16 = !!adapter?.features.has('shader-f16');
const bestPrecision = (device) => (device === 'wasm' ? 'q8' : hasF16 ? 'fp16' : 'fp32');
const precisionsFor = (device) => PRECISIONS.filter((p) => p.devices.includes(device) && (hasF16 || !p.f16));
const settings = {
  device: hasGpu ? 'webgpu' : 'wasm',
  dtype: bestPrecision(hasGpu ? 'webgpu' : 'wasm'),
  voice: 'af_heart',
  speed: 1,
  autoload: true,
  ...load('settings', {}),
};
if (!hasGpu) settings.device = 'wasm';
if (!precisionsFor(settings.device).some((p) => p.id === settings.dtype)) settings.dtype = bestPrecision(settings.device);
const updateSettings = (patch) => { Object.assign(settings, patch); save('settings', settings); };

/* ---------- Word list ---------- */

let words = [];
let sample; // phonemes of the sample sentence
const done = new Set(load('done', []));
let editing = false;

const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/></svg>';

function row({ en, zh, say: phonemes }) {
  const li = document.createElement('li');
  li.className = 'item';
  li.classList.toggle('done', done.has(en));

  const check = document.createElement('label');
  check.className = 'check';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = done.has(en);
  box.setAttribute('aria-label', `Hide “${en}”`);
  box.onchange = () => {
    if (box.checked) done.add(en); else done.delete(en);
    li.classList.toggle('done', box.checked);
    save('done', [...done]);
    renderCount();
  };
  check.append(box);

  const text = document.createElement('div');
  text.className = 'words';
  const enEl = Object.assign(document.createElement('div'), { className: 'en', textContent: en });
  const zhEl = Object.assign(document.createElement('div'), { className: 'zh', textContent: zh, lang: 'zh-Hans' });
  text.append(enEl, zhEl);

  const say = Object.assign(document.createElement('button'), { className: 'icon-btn say', type: 'button', innerHTML: SPEAKER });
  say.setAttribute('aria-label', `Say “${en}”`);
  say.onclick = () => speak(phonemes, li);

  li.append(check, text, say);
  return li;
}

function renderCount() {
  const hidden = words.filter((w) => done.has(w.en)).length;
  const shown = words.length - hidden;
  ui.count.textContent = hidden ? `${shown} to learn, ${hidden} hidden` : `${words.length} words and phrases`;
  const allHidden = words.length > 0 && shown === 0 && !editing;
  ui.empty.hidden = !allHidden;
  if (allHidden) ui.empty.textContent = 'Everything is hidden. Tap “Show hidden” to bring words back.';
}

function renderToggles() {
  const showZh = load('showTranslation', true);
  ui.list.classList.toggle('no-zh', !showZh);
  ui.translation.textContent = showZh ? 'Hide 中文' : 'Show 中文';
  ui.translation.setAttribute('aria-pressed', showZh);
  ui.list.classList.toggle('editing', editing);
  ui.hidden.textContent = editing ? 'Hide checked' : 'Show hidden';
  ui.hidden.setAttribute('aria-pressed', editing);
  renderCount();
}

ui.translation.onclick = () => { save('showTranslation', !load('showTranslation', true)); renderToggles(); };
ui.hidden.onclick = () => { editing = !editing; renderToggles(); };

/* ---------- Speaking ---------- */

let activeRow = null;
let request = 0;

function mark(el, state) {
  activeRow?.classList.remove('busy', 'playing');
  activeRow = state ? el : null;
  if (state) el.classList.add(state);
}

let toastTimer;
function toast(message) {
  ui.toast.textContent = message;
  ui.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 5000);
}

/** Phonemes differ between American and British voices. */
const accent = (phonemes, voice) => (voice.startsWith('b') ? phonemes.gb : phonemes.us);

async function speak(say, el) {
  player.unlock();
  player.stop();
  const mine = ++request; // a newer tap replaces this one
  mark(el, 'busy');
  const { dtype, device, voice, speed } = settings;
  const phonemes = accent(say, voice);
  const key = [device, dtype, voice, speed, phonemes].join('|');
  try {
    let clip = await getClip(key);
    if (!clip) {
      if (!isReady() && !(await downloadedPrecisions()).includes(dtype)) {
        if (mine !== request) return;
        mark(null);
        openSettings();
        setStatus('Download the model once to hear the words.');
        return;
      }
      await loadModel();
      if (mine !== request) return;
      clip = await engine.speak(phonemes, voice, speed);
      putClip(key, clip);
    }
    if (mine !== request) return;
    mark(el, 'playing');
    player.play(clip, () => mark(null));
  } catch (err) {
    if (mine !== request) return;
    mark(null);
    if (err.message === 'Cancelled') return;
    if (ui.settings.open) setStatus(`Couldn’t play that. ${err.message}`, true);
    else toast(`Couldn’t play that. ${err.message}`);
  }
}

/* ---------- Model ---------- */

const isReady = () => engine.config === `${settings.device}:${settings.dtype}`;

function setStatus(message, isError = false) {
  ui.status.textContent = message;
  ui.status.classList.toggle('error', isError);
}

async function loadModel() {
  if (isReady()) return;
  const { device, dtype, voice } = settings;
  // If iOS kills the page for using too much memory, this flag survives and we avoid a crash loop.
  save('loading', dtype);
  ui.download.disabled = true;
  ui.progress.hidden = false;
  setStatus('Loading model…');
  try {
    const onProgress = (p) => {
      if (p.type === 'warming') return setStatus('Preparing the voice…');
      ui.progress.firstElementChild.style.transform = `scaleX(${p.loaded / p.total})`;
      setStatus(`Loading model: ${Math.round(p.loaded / 1e6)} of ${Math.round(p.total / 1e6)} MB`);
    };
    const attempt = () => engine.load({ device, dtype, voice, sample: accent(sample, voice) }, onProgress);
    // Safari occasionally drops a large download with "Internal error"; a fresh worker recovers.
    await attempt().catch((err) => {
      if (err.message === 'Cancelled') throw err;
      return attempt();
    });
    navigator.storage?.persist?.().catch(() => {});
    await renderModel();
  } catch (err) {
    await renderModel();
    if (err.message !== 'Cancelled') setStatus(`The model didn’t load. ${err.message}`, true);
    throw err;
  } finally {
    save('loading', null);
    if (!engine.loading) ui.progress.hidden = true;
  }
}

async function renderModel() {
  const have = await downloadedPrecisions();
  ui.dtype.replaceChildren(...precisionsFor(settings.device)
    .map((p) => new Option(`${p.id}, ${p.mb} MB${have.includes(p.id) ? ' ✓' : ''}`, p.id)));
  ui.device.value = settings.device;
  ui.dtype.value = settings.dtype;
  ui.autoload.checked = settings.autoload;

  const best = bestPrecision(settings.device);
  ui.note.textContent = !hasGpu
    ? 'No GPU is available to this browser, so the model runs on the CPU. On iPhone, WebGPU needs iOS 26 or later.'
    : settings.dtype === best
      ? `${best} is the recommended precision for the ${settings.device === 'webgpu' ? 'GPU' : 'CPU'}.`
      : `${best} is recommended here. Larger models can run out of memory on iPhone.`;

  const downloaded = have.includes(settings.dtype);
  ui.download.disabled = isReady() || !!engine.loading;
  ui.download.textContent = isReady() ? 'Model ready' : downloaded ? 'Load model' : 'Download model';
  if (!engine.loading) setStatus(isReady() ? 'Tap any speaker button to listen.' : downloaded ? 'Downloaded. It loads when you tap a speaker button.' : 'Not downloaded yet. Wi-Fi recommended.');
}

async function changeModel(patch) {
  updateSettings(patch);
  engine.reset(); // frees the old model's memory
  await renderModel();
}

/* ---------- Settings sheet ---------- */

function openSettings() {
  if (!ui.settings.open) ui.settings.showModal();
}

for (const { label, voices } of VOICES) {
  const group = document.createElement('optgroup');
  group.label = label;
  for (const [id, name] of voices) group.append(new Option(name, id));
  ui.voice.append(group);
}
ui.device.querySelector('[value=webgpu]').disabled = !hasGpu;
ui.voice.value = settings.voice;
ui.speed.value = settings.speed;
const renderSpeed = () => { ui.speedOut.textContent = `${Number(ui.speed.value).toFixed(2)}×`; };
renderSpeed();

$('open-settings').onclick = async () => { openSettings(); if (!engine.loading) await renderModel(); };
$('close-settings').onclick = () => ui.settings.close();
ui.settings.onclick = (e) => { if (e.target === ui.settings) ui.settings.close(); };
ui.device.onchange = () => changeModel({ device: ui.device.value, dtype: bestPrecision(ui.device.value) });
ui.dtype.onchange = () => changeModel({ dtype: ui.dtype.value });
ui.autoload.onchange = () => updateSettings({ autoload: ui.autoload.checked });
ui.voice.onchange = () => updateSettings({ voice: ui.voice.value });
ui.speed.oninput = () => { renderSpeed(); updateSettings({ speed: Number(ui.speed.value) }); };
ui.download.onclick = () => loadModel().catch(() => {});
ui.preview.onclick = () => speak(sample, ui.preview);
$('clear-audio').onclick = async () => { await clearClips(); setStatus('Saved audio cleared.'); toast('Saved audio cleared.'); };
$('delete-model').onclick = async () => {
  if (!confirm('Delete the downloaded models? You can download them again later.')) return;
  engine.reset();
  await deleteModels();
  await renderModel();
};

/* ---------- Start ---------- */

async function start() {
  try {
    const res = await fetch('./words.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    ({ words, sample } = await res.json());
    ui.list.replaceChildren(...words.map(row));
  } catch {
    ui.empty.hidden = false;
    ui.empty.textContent = 'The word list didn’t load. Check your connection and reload.';
  }
  renderToggles();

  if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js').catch(() => {});

  const crashedOn = load('loading', null);
  save('loading', null);
  await renderModel();
  if (crashedOn) {
    updateSettings({ autoload: false });
    ui.autoload.checked = false;
    toast(`Loading ${crashedOn} didn’t finish last time. If it keeps happening, pick a smaller precision in Settings.`);
  } else if (settings.autoload && (await downloadedPrecisions()).includes(settings.dtype)) {
    loadModel().catch(() => {});
  }
}
start();
