import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dst = path.resolve(__dirname, '..', 'src-tauri', 'node-runtime', 'node.exe');
fs.mkdirSync(path.dirname(dst), { recursive: true });

const src = process.execPath;
const needCopy =
  !fs.existsSync(dst) ||
  fs.statSync(dst).size !== fs.statSync(src).size;

if (needCopy) {
  fs.copyFileSync(src, dst);
  console.log(`Staged Node runtime -> ${dst} (${(fs.statSync(dst).size / 1048576).toFixed(1)} MB)`);
} else {
  console.log(`Node runtime already staged -> ${dst}`);
}
