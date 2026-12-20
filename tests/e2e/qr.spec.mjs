// QR コード：マイカードの「QRコード」（読み取れる形で出す）と、連絡先の追加の入力欄のカメラ（読んで入れる）。
// カメラは Chromium の偽のカメラを使う（y4m の動画に、ALICE の Nostr ID の QR コードを流す）。
// 読み取りは、アプリと同じ app/vendor/qr-read.js。リレーは stateful な代わり（書くのは「追加」を押したときだけ）。
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { npubFromHex } from '../../app/bech32.js';
import { shortNpub } from '../../app/format.js';
import { writeQrY4m } from '../support/qr-image.mjs';
import { startAccount, trackErrors, useAuthenticator } from '../support/passkey-helpers.mjs';
import { savedEvents, statefulRelay, stubRelays } from '../support/relay-mock.mjs';
import { keyFromSeed } from '../support/signing.mjs';

const ALICE = keyFromSeed(0x61).pubkey;
const ALICE_NPUB = npubFromHex(ALICE);
const INDEXER = 'directory.yabu.me';
const FALLBACK = 'yabu.me';
const VIDEO = join(tmpdir(), `contacts-qr-${process.pid}.y4m`);
writeQrY4m(VIDEO, ALICE_NPUB);

// 偽のカメラと、許可のダイアログを出さない設定。カメラの映像は、上の動画
test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${VIDEO}`],
  },
});
test.afterAll(() => rm(VIDEO, { force: true }));

async function start(page, context) {
  const yabu = statefulRelay();
  const indexer = statefulRelay();
  const errors = trackErrors(page);
  await stubRelays(page, { [INDEXER]: indexer.handler, [FALLBACK]: yabu.handler });
  await useAuthenticator(context, page);
  const me = await startAccount(page);
  return { errors, yabu, me };
}

// 連絡先の一覧の下の「連絡先に追加」を開き、カメラのボタンを押す（シートの中の要素を返す）
async function openDockAdd(page) {
  await page.goto('/#/contacts');
  await page.locator('footer.dock').getByRole('button', { name: '連絡先に追加' }).click();
  return page.getByRole('dialog');
}

// ページの中で、画像の QR コードを読む（アプリと同じ読み取り）。読めなければ null
async function decodeInPage(page, png) {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const { readQr } = await import('/app/vendor/qr-read.js');
    return readQr(data, canvas.width, canvas.height);
  }, png.toString('base64'));
}

test('マイカードの「QRコード」は、Nostr ID を読み取れる QR コードにして出す（ライトでもダークでも、白い地に暗い線）', async ({
  page,
  context,
}, testInfo) => {
  const { errors, me } = await start(page, context);
  const npub = npubFromHex(me.pubkey);
  await page.goto('/#/me');
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.getByRole('button', { name: 'QRコード', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'QRコード' })).toBeVisible();
    await expect(dialog).toContainText(shortNpub(npub));
    const code = dialog.getByRole('img', { name: 'Nostr ID のQRコード' });
    // 作るライブラリは、初めて開くときに読み込む。描けたら、読み込み中の印を外す
    await expect(code.locator('path')).toHaveAttribute('d', /M/);
    await expect(dialog.locator('.qr')).not.toHaveAttribute('aria-busy', 'true');
    expect(await decodeInPage(page, await code.screenshot())).toBe(npub);
    await page.screenshot({ path: testInfo.outputPath(`my-qr-${scheme}.png`) });
    await dialog.getByRole('button', { name: '閉じる', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('連絡先の追加：入力欄のカメラで QR コードを読むと、Nostr ID が入る。書くのは「追加」を押してから', async ({
  page,
  context,
}, testInfo) => {
  // カメラの track を止めた回数を数える（読めたあとに、カメラが切れていることを確かめる）
  await page.addInitScript(() => {
    window.__cameraStops = 0;
    const stop = MediaStreamTrack.prototype.stop;
    MediaStreamTrack.prototype.stop = function () {
      window.__cameraStops += 1;
      return stop.call(this);
    };
  });
  const { errors, yabu, me } = await start(page, context);
  const dialog = await openDockAdd(page);
  await dialog.getByRole('button', { name: 'カメラでQRコードを読み取る' }).click();
  // 偽のカメラは、ALICE の Nostr ID の QR コードを流す。読めたら入力欄に入り、映像は消えて、カメラは切れる
  await expect(dialog.getByRole('textbox', { name: 'Nostr ID または公開鍵' })).toHaveValue(ALICE_NPUB, { timeout: 20_000 });
  await expect(dialog.locator('video')).toHaveCount(0);
  expect(await page.evaluate(() => window.__cameraStops)).toBeGreaterThan(0);
  // 読んだだけでは、書かない
  expect(savedEvents(yabu, { kind: 3, pubkey: me.pubkey })).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('qr-filled.png') });
  await dialog.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('a[href^="#/p/"]')).toHaveCount(1);
  expect(savedEvents(yabu, { kind: 3, pubkey: me.pubkey })[0].tags).toEqual([['p', ALICE]]);
  expect(errors).toEqual([]);
});

test('読み取りの最中は映像を出し、「読み取りをやめる」で入力欄に戻る。カメラは切れる', async ({ page, context }, testInfo) => {
  // QR コードのない灰色の画面を、カメラの代わりにする。止めたとき、この映像の track が終わっていれば、カメラは切れている
  await page.addInitScript(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'gray';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const stream = canvas.captureStream(5);
    window.__cameraTracks = stream.getTracks();
    navigator.mediaDevices.getUserMedia = async () => stream;
  });
  const { errors } = await start(page, context);
  const dialog = await openDockAdd(page);
  await dialog.getByRole('button', { name: 'カメラでQRコードを読み取る' }).click();
  await expect(dialog.getByText('QRコードを枠に合わせてください。')).toBeVisible();
  await expect(dialog.locator('video')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('qr-scanning.png') });
  await dialog.getByRole('button', { name: '読み取りをやめる' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Nostr ID または公開鍵' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'カメラでQRコードを読み取る' })).toBeEnabled();
  await expect(dialog.locator('video')).toHaveCount(0);
  expect(await page.evaluate(() => window.__cameraTracks.every((track) => track.readyState === 'ended'))).toBe(true);
  expect(errors).toEqual([]);
});

test('カメラを使えないときは、理由を出し、入力欄にそのまま入れて追加できる', async ({ page, context }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('カメラの許可がありません', 'NotAllowedError'));
  });
  const { errors, yabu, me } = await start(page, context);
  const dialog = await openDockAdd(page);
  await dialog.getByRole('button', { name: 'カメラでQRコードを読み取る' }).click();
  await expect(dialog.getByRole('status')).toContainText('カメラを使えませんでした。');
  const input = dialog.getByRole('textbox', { name: 'Nostr ID または公開鍵' });
  await expect(input).toBeEnabled();
  await input.fill(ALICE_NPUB);
  await dialog.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(savedEvents(yabu, { kind: 3, pubkey: me.pubkey })[0].tags).toEqual([['p', ALICE]]);
  expect(errors).toEqual([]);
});
