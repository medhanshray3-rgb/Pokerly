// Generates source PNG/SVG artwork for Capacitor, Android, iOS and PWA.
// Run with: node scripts/generate-assets.mjs
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

const BG = '#0B0D0C';
const SPADE_LEAF =
  'M256 64 C 150 190 64 280 64 372 C 64 446 124 494 196 494 C 226 494 246 482 256 464 ' +
  'C 266 482 286 494 316 494 C 388 494 448 446 448 372 C 448 280 362 190 256 64 Z';
const SPADE_STEM = 'M256 436 C 250 520 224 570 176 620 L 336 620 C 288 570 262 520 256 436 Z';

function defs(idPrefix) {
  return `
  <defs>
    <radialGradient id="${idPrefix}-bg" cx="50%" cy="42%" r="68%">
      <stop offset="0%" stop-color="#0D3A2A"/>
      <stop offset="48%" stop-color="#0B1C16"/>
      <stop offset="100%" stop-color="${BG}"/>
    </radialGradient>
    <linearGradient id="spade" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#2DD49A"/>
      <stop offset="45%" stop-color="#00A56A"/>
      <stop offset="100%" stop-color="#006B45"/>
    </linearGradient>
  </defs>`;
}

function spade(scale, cx, cy) {
  const tx = cx - 256 * scale;
  const ty = cy - 338 * scale;
  return `<g transform="translate(${tx} ${ty}) scale(${scale})">
    <path d="${SPADE_STEM}" fill="url(#spade)" />
    <path d="${SPADE_LEAF}" fill="url(#spade)" />
  </g>`;
}

function iconSvg(size, { scale = 0.95, background = true, radius = 0 } = {}) {
  const gradient = spadeGradient();
  if (!background) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
      ${gradient}
      ${spade(scale, 512, 512)}
    </svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
    ${defs('icon')}
    <rect width="1024" height="1024" rx="${radius}" fill="url(#icon-bg)"/>
    <circle cx="512" cy="512" r="452" fill="none" stroke="#123C2D" stroke-width="10"/>
    ${spade(scale, 512, 512)}
  </svg>`;
}

function spadeGradient() {
  return `<defs>
    <linearGradient id="spade" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#2DD49A"/>
      <stop offset="45%" stop-color="#00A56A"/>
      <stop offset="100%" stop-color="#006B45"/>
    </linearGradient>
  </defs>`;
}

function backgroundSvg(size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
    ${defs('bg')}
    <rect width="1024" height="1024" fill="url(#bg-bg)"/>
  </svg>`;
}

function splashSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="2732" height="2732" viewBox="0 0 2732 2732">
    ${defs('splash')}
    <rect width="2732" height="2732" fill="url(#splash-bg)"/>
    <circle cx="1366" cy="1200" r="372" fill="none" stroke="#123C2D" stroke-width="8" opacity="0.85"/>
    ${spade(1.02, 1366, 1200)}
    <text x="1366" y="1640" text-anchor="middle" fill="#F5F7F5"
      font-family="Segoe UI, Helvetica Neue, Arial, sans-serif" font-size="158" font-weight="700" letter-spacing="6">Pokerly</text>
    <text x="1366" y="1742" text-anchor="middle" fill="#929B96"
      font-family="Segoe UI, Helvetica Neue, Arial, sans-serif" font-size="50" font-weight="500" letter-spacing="3">PLAY THE GAME. TRACK THE MONEY.</text>
  </svg>`;
}

function smallLogoSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    ${defs('logo').replace(/splash/g, 'logo')}
    <rect width="512" height="512" rx="96" fill="#0B0D0C"/>
    <rect x="6" y="6" width="500" height="500" rx="92" fill="none" stroke="#0F3325" stroke-width="6"/>
    ${spade(0.44, 256, 256)}
  </svg>`;
}

function maskableSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 1024 1024">
    ${defs('mask')}
    <rect width="1024" height="1024" fill="url(#mask-bg)"/>
    ${spade(0.7, 512, 512)}
  </svg>`;
}

await mkdir('assets', { recursive: true });
await mkdir('public', { recursive: true });

await sharp(Buffer.from(iconSvg(1024, { scale: 0.95 }))).png().toFile('assets/icon-only.png');
await sharp(Buffer.from(backgroundSvg(1024))).png().toFile('assets/icon-background.png');
await sharp(Buffer.from(iconSvg(1024, { scale: 0.72, background: false }))).png().toFile('assets/icon-foreground.png');
await sharp(Buffer.from(splashSvg())).png().toFile('assets/splash.png');
await sharp(Buffer.from(splashSvg())).png().toFile('assets/splash-dark.png');

await sharp(Buffer.from(iconSvg(192, { scale: 0.95 }))).png().toFile('public/icon-192.png');
await sharp(Buffer.from(iconSvg(512, { scale: 0.95 }))).png().toFile('public/icon-512.png');
await sharp(Buffer.from(maskableSvg())).resize(512, 512).png().toFile('public/icon-maskable-512.png');
await sharp(Buffer.from(iconSvg(180, { scale: 0.92 }))).png().toFile('public/apple-touch-icon.png');

const favicon = smallLogoSvg();
const { writeFile } = await import('node:fs/promises');
await writeFile('public/favicon.svg', favicon);
await writeFile('public/icon.svg', favicon);
await writeFile('public/masked-icon.svg', maskableSvg());

console.log('Assets generated.');
