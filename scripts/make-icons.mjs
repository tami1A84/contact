// アプリのアイコンを作り直す：icons/app-icon-source.jpg（原本。オーナーが送った1024×1024の画像）から、各サイズのPNG。
// 描画は Chromium で行う（CHROMIUM_PATH で実行ファイルを指定できる）。
// maskable は OS が円や角丸で切るので、安全な円の中に収まるよう少し小さくして、原本の白い地の上に置く。
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const SOURCE = 'icons/app-icon-source.jpg';
const BACKGROUND = '#FFFFFF'; // 原本の地の色
const MASKABLE_SCALE = 0.76; // 安全な円（直径の80%）の中に、角の丸い枠が収まる大きさ

const source = await readFile(SOURCE);
const uri = `data:image/jpeg;base64,${source.toString('base64')}`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function render(size, file, scale = 1) {
  const inner = Math.round(size * scale);
  const offset = Math.round((size - inner) / 2);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<!doctype html><html><body style="margin:0;overflow:hidden;background:${BACKGROUND}">` +
      `<img src="${uri}" style="position:absolute;left:${offset}px;top:${offset}px;width:${inner}px;height:${inner}px">` +
      '</body></html>',
  );
  await page.waitForFunction(() => document.images[0].complete && document.images[0].naturalWidth > 0);
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: size, height: size } });
  console.log(`wrote ${file} (${size}px)`);
}

// 角の丸めは iPhone のホーム画面が行うので、apple-touch-icon は原本をそのまま（正方形の全面）にする
await render(180, 'icons/apple-touch-icon.png');
await render(192, 'icons/icon-192.png');
await render(512, 'icons/icon-512.png');
await render(512, 'icons/icon-maskable-512.png', MASKABLE_SCALE);

await browser.close();
