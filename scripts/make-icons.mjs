// アプリのアイコンを作り直す：icons/icon.svg（原本）と、各サイズのPNG。
// 印（しるし）の朱に「連」の一字。地色は tokens.css の --tint（ライト #C8401A）と同じ。
// PNG は CSS 変数を使えないので、ここに値を書く。描画は Chromium で行う（CHROMIUM_PATH で実行ファイルを指定できる）。
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const TINT = '#C8401A';
const INK = '#FFFFFF';
const GLYPH = '連';
const FONT = "'Noto Sans CJK JP', 'Hiragino Sans', sans-serif";

const seal = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${TINT}"/>
  <rect x="44" y="44" width="424" height="424" rx="28" fill="none" stroke="${INK}" stroke-width="14"/>
  <text x="256" y="262" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-weight="700" font-size="300" fill="${INK}">${GLYPH}</text>
</svg>
`;

// maskable は OS が円や角丸で切るので、枠をやめて安全な円の中に一字だけ置く
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${TINT}"/>
  <text x="256" y="262" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-weight="700" font-size="230" fill="${INK}">${GLYPH}</text>
</svg>
`;

await writeFile('icons/icon.svg', seal);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function render(svg, size, file) {
  await page.setViewportSize({ width: size, height: size });
  const uri = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  await page.setContent(
    `<!doctype html><html><body style="margin:0;background:${TINT}"><img src="${uri}" width="${size}" height="${size}" style="display:block"></body></html>`,
  );
  await page.waitForFunction(() => document.images[0].complete);
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: size, height: size } });
  console.log(`wrote ${file} (${size}px)`);
}

await render(seal, 192, 'icons/icon-192.png');
await render(seal, 512, 'icons/icon-512.png');
await render(seal, 180, 'icons/apple-touch-icon.png');
await render(maskable, 512, 'icons/icon-maskable-512.png');

await browser.close();
