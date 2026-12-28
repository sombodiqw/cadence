import { LyricLine } from '../types';

const LRC_LINE_RE = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)/;

export function parseLrc(raw: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const row of raw.split(/\r?\n/)) {
    const match = LRC_LINE_RE.exec(row.trim());
    if (!match) continue;
    const min = Number(match[1]);
    const sec = Number(match[2]);
    const fracRaw = match[3] ?? '0';
    const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
    const body = match[4].trim();
    if (!body) continue;

    // Extract optional trailing parenthetical adlib, e.g. "Line text (yeah)"
    const adlibMatch = /^(.*?)\s*\(([^()]{1,32})\)$/.exec(body);
    if (adlibMatch && adlibMatch[1].trim().length > 4) {
      lines.push({
        timeSec: min * 60 + sec + frac,
        text: adlibMatch[1].trim(),
        adlib: `(${adlibMatch[2].trim()})`,
      });
    } else {
      lines.push({ timeSec: min * 60 + sec + frac, text: body });
    }
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

export function getActiveLyricIndex(
  lines: LyricLine[],
  currentTimeSec: number,
  offsetMs = 0,
): number {
  if (lines.length === 0) return -1;
  const effectiveTime = currentTimeSec + offsetMs / 1000;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].timeSec <= effectiveTime) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

export function formatTime(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
