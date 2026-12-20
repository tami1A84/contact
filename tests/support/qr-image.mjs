// テスト用の QR コードの画像。作るのはアプリと同じ app/vendor/qr-write.js（qrMatrix）。
// 読むのは app/vendor/qr-read.js（アプリと同じ読み取り）。カメラの代わりに流す動画（Y4M）も、ここで作る。
import { writeFileSync } from 'node:fs';
import { qrMatrix } from '../../app/vendor/qr-write.js';

const QUIET = 4; // 規格の余白（モジュール4つ分）

// 暗い画素は 0、明るい画素は 255 の正方形（余白つき）。1モジュールを scale 画素にする
export function qrGrayscale(text, scale) {
  const { size, isDark } = qrMatrix(text);
  const side = (size + QUIET * 2) * scale;
  const gray = new Uint8Array(side * side).fill(255);
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (!isDark(row, col)) continue;
      for (let y = 0; y < scale; y += 1) {
        for (let x = 0; x < scale; x += 1) {
          gray[((row + QUIET) * scale + y) * side + (col + QUIET) * scale + x] = 0;
        }
      }
    }
  }
  return { side, gray };
}

// ImageData と同じ形（RGBA）。読み取りの関数（readQr）に、そのまま渡せる
export function qrRgba(text, scale = 8) {
  const { side, gray } = qrGrayscale(text, scale);
  const data = new Uint8ClampedArray(side * side * 4);
  gray.forEach((value, i) => data.set([value, value, value, 255], i * 4));
  return { width: side, height: side, data };
}

// カメラの代わりに流す動画（YUV4MPEG2。Chromium の --use-file-for-fake-video-capture）。中央に QR コードを置く
export function writeQrY4m(file, text, { width = 640, height = 480, frames = 10, scale = 10 } = {}) {
  const { side, gray } = qrGrayscale(text, scale);
  const luma = new Uint8Array(width * height).fill(255);
  const x0 = Math.floor((width - side) / 2);
  const y0 = Math.floor((height - side) / 2);
  for (let y = 0; y < side; y += 1) luma.set(gray.subarray(y * side, (y + 1) * side), (y0 + y) * width + x0);
  const chroma = new Uint8Array((width / 2) * (height / 2)).fill(128);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, chroma, chroma]);
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`);
  writeFileSync(file, Buffer.concat([header, ...Array(frames).fill(frame)]));
}
