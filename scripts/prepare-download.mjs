// Copies the signed release APK into the built website (dist/downloads) and
// writes the version/size info the Download App dialog reads.
// Run this AFTER `npm run build` and AFTER the Android APK is built:
//   node scripts/prepare-download.mjs
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const root = process.cwd();
const apkPath = path.join(root, 'builds', 'pokerly-release.apk');
const distDir = path.join(root, 'dist');
const outDir = path.join(distDir, 'downloads');

if (!existsSync(apkPath)) {
  console.error(`Release APK not found: ${apkPath}\nBuild it first with: cd android && ./gradlew assembleRelease`);
  process.exit(1);
}
if (!existsSync(distDir)) {
  console.error('dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

const gradle = readFileSync(path.join(root, 'android', 'app', 'build.gradle'), 'utf8');
const version = (gradle.match(/versionName\s+"([^"]+)"/) || [])[1] || '1.0.0';
const versionCode = (gradle.match(/versionCode\s+(\d+)/) || [])[1] || '1';

const apk = readFileSync(apkPath);
const sha256 = createHash('sha256').update(apk).digest('hex');
const fileName = 'pokerly-android.apk';

mkdirSync(outDir, { recursive: true });
copyFileSync(apkPath, path.join(outDir, fileName));
writeFileSync(
  path.join(outDir, 'latest.json'),
  JSON.stringify(
    {
      version,
      versionCode: Number(versionCode),
      file: fileName,
      sizeBytes: statSync(apkPath).size,
      sha256,
      builtAt: new Date().toISOString(),
    },
    null,
    2,
  ) + '\n',
);

console.log(`Prepared dist/downloads/${fileName} (v${version}, ${(apk.length / (1024 * 1024)).toFixed(1)} MB, sha256 ${sha256})`);
