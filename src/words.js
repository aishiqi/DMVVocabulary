const HAN = /\p{Script=Han}/u;

/**
 * words.txt holds two kinds of entries:
 *   "Brake — 刹车"                      (one line)
 *   "Start the engine." / "启动发动机。" (English line, translation directly below)
 * Anything else (titles, intro) is ignored.
 */
export function parseWords(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim());
  const seen = new Set();
  const items = [];
  const add = (en, zh) => {
    if (seen.has(en)) return;
    seen.add(en);
    items.push({ en, zh });
  };
  for (let i = 0; i < lines.length; i++) {
    const pair = lines[i].match(/^(.+?)\s+[—–-]\s+(.+)$/);
    if (pair && !HAN.test(pair[1]) && HAN.test(pair[2])) {
      add(pair[1], pair[2]);
    } else if (lines[i] && !HAN.test(lines[i]) && HAN.test(lines[i + 1] ?? '')) {
      add(lines[i], lines[++i]);
    }
  }
  return items;
}

/** "Gas pedal / Accelerator" reads better as two phrases than as "slash". */
export const speakable = (en) => en.replace(/\s*\/\s*/g, ', ');
