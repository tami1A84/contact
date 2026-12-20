// QR コード：作る（app/vendor/qr-write.js）→ 画像にする → 読む（app/vendor/qr-read.js）。アプリに入れるものと同じ bundle を使う。
import test from 'node:test';
import assert from 'node:assert/strict';
import { npubFromHex } from '../../app/bech32.js';
import { personKeyFrom } from '../../app/person-key.js';
import { readQr } from '../../app/vendor/qr-read.js';
import { qrMatrix } from '../../app/vendor/qr-write.js';
import { qrRgba } from '../support/qr-image.mjs';

const HEX = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';
const NPUB = npubFromHex(HEX);

test('Nostr ID（npub）を QR コードにすると、読み直して同じ文字になる', () => {
  const image = qrRgba(NPUB, 8);
  assert.equal(readQr(image.data, image.width, image.height), NPUB);
});

test('nostr: の付いた Nostr ID も、読み直して、公開鍵に戻せる', () => {
  const text = `nostr:${NPUB}`;
  const image = qrRgba(text, 8);
  const read = readQr(image.data, image.width, image.height);
  assert.equal(read, text);
  assert.equal(personKeyFrom(read), HEX);
});

test('QR コードのない真っ白な画像は、読めない（null）', () => {
  const side = 200;
  const data = new Uint8ClampedArray(side * side * 4).fill(255);
  assert.equal(readQr(data, side, side), null);
});

test('qrMatrix は、規格どおりの大きさ（バージョンごとに 21 + 4 × (version - 1) モジュール）を返す', () => {
  const { size } = qrMatrix(NPUB);
  assert.ok(size >= 21 && (size - 21) % 4 === 0, `size ${size}`);
  // 左上の位置検出パターン（角の黒いモジュール）
  assert.equal(qrMatrix(NPUB).isDark(0, 0), true);
});
