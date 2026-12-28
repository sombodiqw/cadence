import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

// 1. WCAG Contrast Check (mirrors replica-design/contrast.py)
function relLum(hex) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(hexA, hexB) {
  const l1 = relLum(hexA);
  const l2 = relLum(hexB);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

const tokens = JSON.parse(fs.readFileSync(path.join(root, 'replica/design/tokens.json'), 'utf8'));
let contrastFailures = 0;
console.log('=== 1. WCAG CONTRAST CHECK ===');
for (const pair of tokens.pairs) {
  const [fgKey, bgKey, kind] = pair;
  const ratio = contrastRatio(tokens.color[fgKey], tokens.color[bgKey]);
  const floor = kind === 'ui' ? 3.0 : 4.5;
  const pass = ratio >= floor;
  if (!pass) contrastFailures++;
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${fgKey} on ${bgKey}: ${ratio.toFixed(2)}:1 (min ${floor}:1)`);
}

// 2. Feature Parity Check (mirrors replica-diff/parity.py)
const csvRaw = fs.readFileSync(path.join(root, 'replica/features.csv'), 'utf8').trim().split(/\r?\n/);
const weights = { must: 3, should: 2, could: 1 };
let totalW = 0;
let earnedW = 0;
let mustTotal = 0;
let mustDone = 0;
const missing = [];

for (const line of csvRaw.slice(1)) {
  const [feature, area, priority, original, clone] = line.split(',');
  if (original !== 'yes' || clone === 'skip') continue;
  const w = weights[priority] ?? 1;
  totalW += w;
  if (priority === 'must') mustTotal++;
  if (clone === 'yes') {
    earnedW += w;
    if (priority === 'must') mustDone++;
  } else if (clone === 'partial') {
    earnedW += w * 0.5;
    missing.push(`[${priority}] ${area}: ${feature} (partial)`);
  } else {
    missing.push(`[${priority}] ${area}: ${feature}`);
  }
}

const parityScore = totalW > 0 ? (earnedW / totalW) * 100 : 100;
console.log('\n=== 2. FEATURE PARITY ===');
console.log(`  Score: ${parityScore.toFixed(1)}% | Must-haves: ${mustDone}/${mustTotal}`);
if (missing.length > 0) {
  console.log('  Missing:', missing.join('; '));
}

// 3. Brand Sweep Check (mirrors replica-brand/sweep.py)
const brand = JSON.parse(fs.readFileSync(path.join(root, 'replica/brand.json'), 'utf8'));
const needles = [...brand.avoid, ...brand.domains, ...brand.colors].map((s) => s.toLowerCase());
const ignoreDirs = new Set(['node_modules', 'dist', 'replica', '.git']);
const hits = [];

function scanDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDir(full);
    } else if (/\.(ts|tsx|js|jsx|mjs|css|html|json)$/i.test(entry.name)) {
      const content = fs.readFileSync(full, 'utf8').toLowerCase();
      for (const n of needles) {
        if (content.includes(n)) {
          hits.push(`${path.relative(root, full)} matched "${n}"`);
        }
      }
    }
  }
}
scanDir(root);

console.log('\n=== 3. BRAND SWEEP ===');
if (hits.length === 0) {
  console.log('  CLEAN — zero references to original brand, domains, or colors outside replica/');
} else {
  console.log('  HITS:', hits.join('\n  '));
}

if (contrastFailures > 0 || hits.length > 0 || mustDone < mustTotal) {
  process.exitCode = 1;
}
