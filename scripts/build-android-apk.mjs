import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT_DIR, 'android-app');
const RES_DIR = path.join(ANDROID_DIR, 'res');
const SRC_DIR = path.join(ANDROID_DIR, 'src');
const MANIFEST_PATH = path.join(ANDROID_DIR, 'AndroidManifest.xml');
const BUILD_DIR = path.join(ANDROID_DIR, '.build');
const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const KEYSTORE_PATH = path.join(ANDROID_DIR, 'cadence-release.keystore');
const OUTPUT_APK = path.join(RELEASE_DIR, 'Cadence-Remote-1.2.1.apk');

const VERSION_CODE = '120';
const VERSION_NAME = '1.2.1';
const MIN_SDK = '24';
const TARGET_SDK = '34';
const KEY_ALIAS = 'cadence';
const KEY_PASS = 'cadence-remote-2026';

const isWin = process.platform === 'win32';

function resolveValidJavaHome() {
  const javaExe = isWin ? 'java.exe' : 'java';
  if (process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin', javaExe))) {
    return process.env.JAVA_HOME;
  }
  try {
    const out = execFileSync(isWin ? 'where.exe' : 'which', ['javac'], {
      stdio: 'pipe',
      encoding: 'utf8',
    });
    const first = out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (first && fs.existsSync(first)) {
      const real = fs.realpathSync(first);
      const home = path.dirname(path.dirname(real));
      if (fs.existsSync(path.join(home, 'bin', javaExe))) {
        return home;
      }
    }
  } catch {
    // Fallback to querying java.home from java -XshowSettings:properties
  }
  try {
    const res = execFileSync(javaExe, ['-XshowSettings:properties', '-version'], {
      stdio: 'pipe',
      encoding: 'utf8',
    });
    const match = res.match(/java\.home\s*=\s*(.+)/);
    if (match && fs.existsSync(path.join(match[1].trim(), 'bin', javaExe))) {
      return match[1].trim();
    }
  } catch (err) {
    const stderr = err?.stderr ? String(err.stderr) : '';
    const match = stderr.match(/java\.home\s*=\s*(.+)/);
    if (match && fs.existsSync(path.join(match[1].trim(), 'bin', javaExe))) {
      return match[1].trim();
    }
  }
  return '';
}

const VALID_JAVA_HOME = resolveValidJavaHome();
const TOOL_ENV = { ...process.env };
if (VALID_JAVA_HOME) {
  TOOL_ENV.JAVA_HOME = VALID_JAVA_HOME;
} else {
  delete TOOL_ENV.JAVA_HOME;
}

function runTool(toolPath, args, opts = {}) {
  const lower = toolPath.toLowerCase();
  if (isWin && (lower.endsWith('.bat') || lower.endsWith('.cmd'))) {
    return execFileSync('cmd.exe', ['/c', toolPath, ...args], {
      stdio: 'pipe',
      encoding: 'utf8',
      env: TOOL_ENV,
      ...opts,
    });
  }
  return execFileSync(toolPath, args, {
    stdio: 'pipe',
    encoding: 'utf8',
    env: TOOL_ENV,
    ...opts,
  });
}

function locateAndroidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk'),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    path.join(os.homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'platforms')) && fs.existsSync(path.join(dir, 'build-tools'))) {
      return dir;
    }
  }
  throw new Error(`Android SDK not found. Checked: ${candidates.join(', ')}`);
}

function pickLatestDir(parentDir, predicate) {
  const entries = fs
    .readdirSync(parentDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

  for (const name of entries) {
    const full = path.join(parentDir, name);
    if (!predicate || predicate(full, name)) return full;
  }
  return null;
}

function locateJdkTool(name) {
  const exe = isWin ? `${name}.exe` : name;
  if (VALID_JAVA_HOME) {
    const candidate = path.join(VALID_JAVA_HOME, 'bin', exe);
    if (fs.existsSync(candidate)) return candidate;
  }
  return exe;
}

function collectFiles(dir, ext) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, ext));
    } else if (entry.name.endsWith(ext)) {
      out.push(full);
    }
  }
  return out;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateFallbackLauncherPng(size = 192) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const outerR = size * 0.34;
  const ringW = size * 0.06;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      let r = 9;
      let g = 11;
      let b = 18;
      let a = 255;

      if (Math.abs(dist - outerR) <= ringW / 2) {
        const t = x / size;
        r = Math.round(56 + (245 - 56) * t);
        g = Math.round(189 + (158 - 189) * t);
        b = Math.round(248 + (11 - 248) * t);
      }

      const barW = size * 0.055;
      const inLeft = Math.abs(x - (cx - size * 0.12)) < barW / 2 && Math.abs(y - cy) < size * 0.11;
      const inMid = Math.abs(x - cx) < barW / 2 && Math.abs(y - cy) < size * 0.17;
      const inRight = Math.abs(x - (cx + size * 0.12)) < barW / 2 && Math.abs(y - cy) < size * 0.08;
      if (inLeft || inMid || inRight) {
        r = 244;
        g = 246;
        b = 251;
      }

      const idx = rowStart + 1 + x * 4;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function ensureLauncherIcon() {
  const iconDir = path.join(RES_DIR, 'mipmap-xxxhdpi');
  fs.mkdirSync(iconDir, { recursive: true });
  const targetIcon = path.join(iconDir, 'ic_launcher.png');
  const sourceIcon = path.join(ROOT_DIR, 'build', 'icon.png');

  if (fs.existsSync(sourceIcon)) {
    fs.copyFileSync(sourceIcon, targetIcon);
    return `copied from ${path.relative(ROOT_DIR, sourceIcon)}`;
  }

  fs.writeFileSync(targetIcon, generateFallbackLauncherPng(192));
  return 'generated 192x192 launcher icon';
}

function ensureKeystore(keytool) {
  if (fs.existsSync(KEYSTORE_PATH)) return;
  console.log('Generating persistent signing keystore...');
  runTool(keytool, [
    '-genkeypair',
    '-v',
    '-keystore',
    KEYSTORE_PATH,
    '-storetype',
    'PKCS12',
    '-alias',
    KEY_ALIAS,
    '-keyalg',
    'RSA',
    '-keysize',
    '2048',
    '-validity',
    '10000',
    '-storepass',
    KEY_PASS,
    '-keypass',
    KEY_PASS,
    '-dname',
    'CN=Cadence Remote, OU=Cadence, O=Cadence, L=Local, ST=Local, C=US',
  ]);
}

function main() {
  const sdkDir = locateAndroidSdk();
  const preferredPlatform = path.join(sdkDir, 'platforms', `android-${TARGET_SDK}`);
  const platformDir = fs.existsSync(path.join(preferredPlatform, 'android.jar'))
    ? preferredPlatform
    : pickLatestDir(path.join(sdkDir, 'platforms'), (dir) => fs.existsSync(path.join(dir, 'android.jar')));

  if (!platformDir) {
    throw new Error(`No Android platform with android.jar found in ${path.join(sdkDir, 'platforms')}`);
  }
  const androidJar = path.join(platformDir, 'android.jar');

  const aapt2Name = isWin ? 'aapt2.exe' : 'aapt2';
  const d8Name = isWin ? 'd8.bat' : 'd8';
  const zipalignName = isWin ? 'zipalign.exe' : 'zipalign';
  const apksignerName = isWin ? 'apksigner.bat' : 'apksigner';

  const buildToolsDir = pickLatestDir(path.join(sdkDir, 'build-tools'), (dir) =>
    fs.existsSync(path.join(dir, aapt2Name)) &&
    fs.existsSync(path.join(dir, d8Name)) &&
    fs.existsSync(path.join(dir, zipalignName)) &&
    fs.existsSync(path.join(dir, apksignerName)),
  );
  if (!buildToolsDir) {
    throw new Error(`No complete Android build-tools found in ${path.join(sdkDir, 'build-tools')}`);
  }

  const aapt2 = path.join(buildToolsDir, aapt2Name);
  const d8 = path.join(buildToolsDir, d8Name);
  const zipalign = path.join(buildToolsDir, zipalignName);
  const apksigner = path.join(buildToolsDir, apksignerName);
  const javac = locateJdkTool('javac');
  const jarTool = locateJdkTool('jar');
  const keytool = locateJdkTool('keytool');

  console.log(`Android SDK: ${sdkDir}`);
  console.log(`Platform:    ${path.basename(platformDir)}`);
  console.log(`Build-tools: ${path.basename(buildToolsDir)}`);

  const iconNote = ensureLauncherIcon();
  console.log(`Icon:        ${iconNote}`);
  ensureKeystore(keytool);

  // Clean build workspace
  fs.rmSync(BUILD_DIR, { recursive: true, force: true });
  const genDir = path.join(BUILD_DIR, 'gen');
  const classesDir = path.join(BUILD_DIR, 'classes');
  const dexDir = path.join(BUILD_DIR, 'dex');
  fs.mkdirSync(genDir, { recursive: true });
  fs.mkdirSync(classesDir, { recursive: true });
  fs.mkdirSync(dexDir, { recursive: true });
  fs.mkdirSync(RELEASE_DIR, { recursive: true });

  const resZip = path.join(BUILD_DIR, 'res.zip');
  const baseApk = path.join(BUILD_DIR, 'base.apk');
  const alignedApk = path.join(BUILD_DIR, 'aligned.apk');

  console.log('1/6 Compiling resources (aapt2 compile)...');
  runTool(aapt2, ['compile', '--dir', RES_DIR, '-o', resZip]);

  console.log('2/6 Linking resources & manifest (aapt2 link)...');
  runTool(aapt2, [
    'link',
    '-o',
    baseApk,
    '-I',
    androidJar,
    '--manifest',
    MANIFEST_PATH,
    '--java',
    genDir,
    '--min-sdk-version',
    MIN_SDK,
    '--target-sdk-version',
    TARGET_SDK,
    '--version-code',
    VERSION_CODE,
    '--version-name',
    VERSION_NAME,
    '--auto-add-overlay',
    resZip,
  ]);

  const javaFiles = [...collectFiles(SRC_DIR, '.java'), ...collectFiles(genDir, '.java')];
  if (javaFiles.length === 0) {
    throw new Error('No Java source files found to compile.');
  }

  console.log(`3/6 Compiling ${javaFiles.length} Java file(s) (javac --release 8)...`);
  runTool(javac, ['--release', '8', '-encoding', 'UTF-8', '-cp', androidJar, '-d', classesDir, ...javaFiles]);

  const classFiles = collectFiles(classesDir, '.class');
  console.log(`4/6 Converting ${classFiles.length} class file(s) to DEX (d8)...`);
  runTool(d8, ['--min-api', MIN_SDK, '--lib', androidJar, '--output', dexDir, ...classFiles]);

  console.log('5/6 Packaging classes.dex & aligning APK (jar + zipalign)...');
  runTool(jarTool, ['uf', baseApk, '-C', dexDir, 'classes.dex']);
  runTool(zipalign, ['-f', '-p', '4', baseApk, alignedApk]);

  console.log('6/6 Signing & verifying APK (apksigner)...');
  runTool(apksigner, [
    'sign',
    '--ks',
    KEYSTORE_PATH,
    '--ks-key-alias',
    KEY_ALIAS,
    '--ks-pass',
    `pass:${KEY_PASS}`,
    '--key-pass',
    `pass:${KEY_PASS}`,
    '--out',
    OUTPUT_APK,
    alignedApk,
  ]);

  const verifyOut = runTool(apksigner, ['verify', '--verbose', OUTPUT_APK]);
  const stat = fs.statSync(OUTPUT_APK);

  console.log('\nAPK build succeeded!');
  console.log(`Output: ${OUTPUT_APK}`);
  console.log(`Size:   ${stat.size} bytes (${(stat.size / 1024).toFixed(1)} KB)`);
  console.log('Verification:\n' + verifyOut.trim());
}

main();
