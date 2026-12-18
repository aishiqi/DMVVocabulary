import { PRECISIONS } from './config.js';
import { VOICES } from './voices.js';
import { Engine } from './engine.js';
import * as player from './player.js';
import { load, save, getClip, putClip, clearClips, downloadedPrecisions, deleteModels, removeOutdated } from './store.js';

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
  box.setAttribute('aria-label', `隐藏“${en}”`);
  box.onchange = () => {
    if (box.checked) done.add(en); else done.delete(en);
    li.classList.toggle('done', box.checked);
    save('done', [...done]);
    renderCount();
  };
  check.append(box);

  const text = document.createElement('div');
  text.className = 'words';
  const enEl = Object.assign(document.createElement('div'), { className: 'en', textContent: en, lang: 'en' });
  const zhEl = Object.assign(document.createElement('div'), { className: 'zh', textContent: zh, lang: 'zh-Hans' });
  text.append(enEl, zhEl);

  const say = Object.assign(document.createElement('button'), { className: 'icon-btn say', type: 'button', innerHTML: SPEAKER });
  say.setAttribute('aria-label', `朗读“${en}”`);
  say.onclick = () => speak(phonemes, li);

  li.append(check, text, say);
  return li;
}

function renderCount() {
  const hidden = words.filter((w) => done.has(w.en)).length;
  const shown = words.length - hidden;
  ui.count.textContent = hidden ? `待学 ${shown} 条，已隐藏 ${hidden} 条` : `共 ${words.length} 条单词和指令`;
  const allHidden = words.length > 0 && shown === 0 && !editing;
  ui.empty.hidden = !allHidden;
  if (allHidden) ui.empty.textContent = '全部词句都已隐藏。点按“显示已隐藏”可以找回。';
}

function renderToggles() {
  const showZh = load('showTranslation', true);
  ui.list.classList.toggle('no-zh', !showZh);
  ui.translation.textContent = showZh ? '隐藏翻译' : '显示翻译';
  ui.translation.setAttribute('aria-pressed', showZh);
  ui.list.classList.toggle('editing', editing);
  ui.hidden.textContent = editing ? '隐藏已勾选' : '显示已隐藏';
  ui.hidden.setAttribute('aria-pressed', editing);
  renderCount();
}

ui.translation.onclick = () => { save('showTranslation', !load('showTranslation', true)); renderToggles(); };
ui.hidden.onclick = () => { editing = !editing; renderToggles(); };

/* ---------- Speaking ---------- */

let activeRow = null;
let request = 0;
let lastResult = '无';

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
        player.idle();
        openSettings();
        setStatus('请先下载模型，只需下载一次。');
        return;
      }
      await loadModel();
      if (mine !== request) return;
      const started = performance.now();
      clip = await engine.speak(phonemes, voice, speed);
      lastResult = `${Math.round(performance.now() - started)} ms, 粗糙度 ${clip.rough.toFixed(2)}`;
      putClip(key, clip);
    }
    if (mine !== request) return;
    mark(el, 'playing');
    await player.play(clip, () => { mark(null); player.idle(); });
  } catch (err) {
    if (mine !== request) return;
    mark(null);
    player.idle();
    if (err.message === 'Cancelled') return;
    lastResult = err.message;
    if (err.code === 'noise' && settings.device === 'webgpu') { await useCpu(); openSettings(); return; }
    if (ui.settings.open) setStatus(`无法播放。${err.message}`, true);
    else toast(`无法播放。${err.message}`);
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
  setStatus('正在加载模型…');
  try {
    const onProgress = (p) => {
      if (p.type === 'warming') return setStatus('正在准备声音…');
      ui.progress.firstElementChild.style.transform = `scaleX(${p.loaded / p.total})`;
      setStatus(p.loaded < p.total
        ? `正在加载模型：${Math.round(p.loaded / 1e6)} / ${Math.round(p.total / 1e6)} MB`
        : '正在启动模型，可能需要十几秒…');
    };
    const attempt = () => engine.load({ device, dtype, voice, sample: accent(sample, voice) }, onProgress);
    // Safari occasionally drops a large download with "Internal error"; a fresh worker recovers.
    await attempt().catch((err) => {
      if (err.message === 'Cancelled' || err.code === 'noise') throw err;
      return attempt();
    });
    navigator.storage?.persist?.().catch(() => {});
    await renderModel();
  } catch (err) {
    await renderModel();
    if (err.message !== 'Cancelled') setStatus(`模型加载失败。${err.message}`, true);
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
    ? '当前浏览器无法使用 GPU，模型将在 CPU 上运行。iPhone 需要 iOS 26 或更高版本才能使用 GPU。'
    : settings.dtype === best
      ? `${settings.device === 'webgpu' ? 'GPU' : 'CPU'} 推荐使用 ${best}。`
      : `推荐使用 ${best}。较大的模型可能会让 iPhone 内存不足。`;

  const downloaded = have.includes(settings.dtype);
  ui.download.disabled = isReady() || !!engine.loading;
  ui.download.textContent = isReady() ? '模型已就绪' : downloaded ? '加载模型' : '下载模型';
  if (!engine.loading) setStatus(isReady() ? '点按任意喇叭按钮即可收听。' : downloaded ? '已下载，点按喇叭按钮时会自动加载。' : '尚未下载，建议连接 Wi-Fi。');
}

/** The GPU on this device gets the maths wrong, so stop using it. */
async function useCpu() {
  await changeModel({ device: 'wasm', dtype: bestPrecision('wasm') });
  if (!(await downloadedPrecisions()).includes(settings.dtype)) setStatus('这台设备的 GPU 生成的是噪音，已改用 CPU。请点按“下载模型”（92 MB）。', true);
  else setStatus('这台设备的 GPU 生成的是噪音，已改用 CPU。请再点一次喇叭。', true);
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
ui.download.onclick = () => loadModel().catch((err) => { if (err.code === 'noise' && settings.device === 'webgpu') useCpu(); });
ui.preview.onclick = () => speak(sample, ui.preview);
$('clear-audio').onclick = async () => { await clearClips(); setStatus('已清除保存的音频。'); toast('已清除保存的音频。'); };
$('delete-model').onclick = async () => {
  if (!confirm('要删除已下载的模型吗？以后可以重新下载。')) return;
  engine.reset();
  await deleteModels();
  await renderModel();
};

$('copy-info').onclick = async () => {
  const info = [
    `版本 ${__BUILD__}`,
    navigator.userAgent,
    `GPU ${hasGpu ? `${adapter.info?.vendor ?? ''} ${adapter.info?.architecture ?? ''} f16=${hasF16}` : '无'}`,
    `设置 ${settings.device} ${settings.dtype} ${settings.voice} ${settings.speed}×`,
    `模型 ${isReady() ? '已就绪' : '未加载'}：${ui.status.textContent}`,
    `上次生成 ${lastResult}`,
    `音频 ${player.state()}`,
  ].join('\n');
  try { await navigator.clipboard.writeText(info); setStatus('已复制，可以粘贴发给开发者。'); } catch { prompt('请复制以下内容：', info); }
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
    ui.empty.textContent = '词表加载失败。请检查网络后刷新页面。';
  }
  renderToggles();

  if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js').catch(() => {});

  await removeOutdated();
  const crashedOn = load('loading', null);
  save('loading', null);
  await renderModel();
  if (crashedOn) {
    updateSettings({ autoload: false });
    ui.autoload.checked = false;
    toast(`上次加载 ${crashedOn} 模型时中断了。如果反复出现，请在设置中改用更小的模型或 CPU。`);
  } else if (settings.autoload && (await downloadedPrecisions()).includes(settings.dtype)) {
    loadModel().catch((err) => { if (err.code === 'noise') useCpu(); });
  }
}
start();
