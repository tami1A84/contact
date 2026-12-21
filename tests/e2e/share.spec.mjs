// マイカードの「共有」（issue #18）：iPhone の共有シート（navigator.share）に、追加のリンク（開くと Nostr ID の追加の画面が出る）を渡す。
// 共有シートが使えないとき、または共有ができなかったときは、リンクをコピーして、共有ボタンの下に「コピーしました」を短く出す。
// 連絡先カード（issue #22）の「共有」は、共有シートを使わず、Nostr ID（npub）をコピーするだけ。
// 共有をやめたときは、何も出さず、コピーもしない。リレーはつながない（モックだけ）。
// 共有シートは Chromium には無いので、navigator.share を差し替えて、呼ばれた引数を記録する。
import { expect, test } from '@playwright/test';
import { npubFromHex } from '../../app/bech32.js';
import { startAccount, trackErrors, useAuthenticator } from '../support/passkey-helpers.mjs';
import { statefulRelay, stubRelays } from '../support/relay-mock.mjs';
import { keyFromSeed, signed } from '../support/signing.mjs';

const INDEXER = 'directory.yabu.me';
const FALLBACK = 'yabu.me';
// 本番のドメインの、追加のリンク（app/add-link.js と同じ形）
const LINK = (npub) => `https://www.ncontacts.xyz/#/add/${npub}`;
// 連絡先カードの相手（add-link.spec.mjs と同じ鍵の作り方）
const ALICE_KEY = keyFromSeed(0x61);
const ALICE_NPUB = npubFromHex(ALICE_KEY.pubkey);

async function start(page, context) {
  const yabu = statefulRelay();
  const indexer = statefulRelay();
  // 相手の名前（kind:0）は、読みのリレーから届く。連絡先カードに名前を出すため、先に置いておく
  const profile = signed(ALICE_KEY.sk, { kind: 0, content: JSON.stringify({ display_name: 'Alice Example', name: 'alice' }) });
  indexer.store.set(`${ALICE_KEY.pubkey}:0`, profile);
  yabu.store.set(`${ALICE_KEY.pubkey}:0`, profile);
  const errors = trackErrors(page);
  await stubRelays(page, { [INDEXER]: indexer.handler, [FALLBACK]: yabu.handler });
  await useAuthenticator(context, page);
  const me = await startAccount(page);
  return { errors, me, yabu };
}

// 共有の仕組み（navigator.share）と、コピーの振る舞いを決める。
// share: 'none' は共有の仕組みがない環境、'ok' は共有シートを開いたことにする、'abort' は共有をやめた、'denied' は許可されなかった
// clipboard: 'real' は本物のクリップボード、'ok' は呼ばれた回数と内容を記録する、'denied' は失敗させる
async function fakeBrowser(page, { share, clipboard }) {
  await page.addInitScript(
    ({ share, clipboard }) => {
      window.__shares = [];
      window.__copies = 0;
      window.__copied = null;
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value:
          share === 'none'
            ? undefined
            : async (data) => {
                window.__shares.push(data);
                if (share === 'abort') throw new DOMException('Share canceled', 'AbortError');
                if (share === 'denied') throw new DOMException('not allowed', 'NotAllowedError');
              },
      });
      if (clipboard !== 'real') {
        navigator.clipboard.writeText = async (text) => {
          if (clipboard === 'denied') throw new DOMException('denied', 'NotAllowedError');
          window.__copies += 1;
          window.__copied = text;
        };
      }
    },
    { share, clipboard },
  );
}

test('共有シートが使えないときは、リンクをコピーし、「コピーしました」を共有の下に短く出す（ライトとダーク）', async ({
  page,
  context,
}, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fakeBrowser(page, { share: 'none', clipboard: 'real' });
  const { errors, me } = await start(page, context);
  const npub = npubFromHex(me.pubkey);
  await page.goto('/#/me');
  const qr = page.getByRole('button', { name: 'QRコード', exact: true });
  // 描画を待ってから位置を測る（goto のあとは、まだ描画されていないことがある）
  await expect(qr).toBeVisible();
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    const qrBefore = await qr.boundingBox();
    await page.getByRole('button', { name: '共有', exact: true }).click();
    await expect(page.getByText('コピーしました', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(LINK(npub));
    // 結果を出しても、並びは動かない（QRコードの位置は変わらない）
    expect((await qr.boundingBox()).x).toBeCloseTo(qrBefore.x, 1);
    await page.screenshot({ path: testInfo.outputPath(`my-share-copied-${scheme}.png`) });
    // 2 秒たつと、結果は消える
    await expect(page.getByText('コピーしました', { exact: true })).toHaveCount(0, { timeout: 5_000 });
  }
  expect(errors).toEqual([]);
});

test('共有シートが使えるときは、追加のリンクを url として共有シートに渡す。コピーはしない', async ({ page, context }, testInfo) => {
  await fakeBrowser(page, { share: 'ok', clipboard: 'ok' });
  const { errors, me } = await start(page, context);
  const npub = npubFromHex(me.pubkey);
  await page.goto('/#/me');
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__shares.length)).toBe(1);
  expect(await page.evaluate(() => window.__shares[0])).toEqual({ url: LINK(npub) });
  expect(await page.evaluate(() => window.__copies)).toBe(0);
  await expect(page.getByText('コピーしました', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '共有', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('my-share-requested.png') });
  // 受け取った人がリンクを開いたときの見立て：同じ場所（#/add/…）を開くと、Nostr ID を入れた追加の画面が出る
  const { url } = await page.evaluate(() => window.__shares[0]);
  await page.goto(`/${new URL(url).hash}`);
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Nostr ID または公開鍵' })).toHaveValue(npub);
  expect(errors).toEqual([]);
});

test('共有シートをやめたときは、何も出さず、コピーもしない', async ({ page, context }) => {
  await fakeBrowser(page, { share: 'abort', clipboard: 'ok' });
  const { errors } = await start(page, context);
  await page.goto('/#/me');
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__shares.length)).toBe(1);
  // 結果が出るまで少し待ってから、何も出ていないことを確かめる
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__copies)).toBe(0);
  await expect(page.getByText('コピーしました', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '共有', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('共有が許可されないときは、リンクをコピーに回し、「コピーしました」を出す', async ({ page, context }) => {
  await fakeBrowser(page, { share: 'denied', clipboard: 'ok' });
  const { errors, me } = await start(page, context);
  const npub = npubFromHex(me.pubkey);
  await page.goto('/#/me');
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect(page.getByText('コピーしました', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__copied)).toBe(LINK(npub));
  expect(errors).toEqual([]);
});

test('コピーもできないときは、「コピーできません」を出す', async ({ page, context }) => {
  await fakeBrowser(page, { share: 'none', clipboard: 'denied' });
  const { errors } = await start(page, context);
  await page.goto('/#/me');
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect(page.getByText('コピーできません', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

// 連絡先に入っている人のカード（issue #22）：追加の画面から相手を入れてから、カードを開く。書くのは「追加」を押したときだけ
async function addAlice(page) {
  await page.goto(`/#/add/${ALICE_NPUB}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox', { name: 'Nostr ID または公開鍵' })).toHaveValue(ALICE_NPUB);
  await dialog.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto(`/#/p/${ALICE_NPUB}`);
  await expect(page.getByRole('heading', { name: 'Alice Example' })).toBeVisible();
  // 連絡先に入っている人のカードには「連絡先から削除」を出さない（削除は「…」メニューから。登録は「連絡先に追加」が出ないことで確かめる）
  await expect(page.getByRole('button', { name: '連絡先から削除', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '連絡先に追加', exact: true })).toHaveCount(0);
}

test('連絡先カードの「共有」：共有シートは開かず、Nostr ID（npub）をコピーし、「コピーしました」を共有の下に短く出す（ライトとダーク）', async ({
  page,
  context,
}, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fakeBrowser(page, { share: 'ok', clipboard: 'real' });
  const { errors } = await start(page, context);
  await addAlice(page);
  const share = page.getByRole('button', { name: '共有', exact: true });
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await share.click();
    await expect(page.getByText('コピーしました', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ALICE_NPUB);
    expect(await page.evaluate(() => window.__shares.length)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath(`contact-share-copied-${scheme}.png`) });
    // 2 秒たつと、結果は消える
    await expect(page.getByText('コピーしました', { exact: true })).toHaveCount(0, { timeout: 5_000 });
  }
  expect(errors).toEqual([]);
});

test('連絡先カードからコピーした npub は、開くと同じ人のカードが出る', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await fakeBrowser(page, { share: 'ok', clipboard: 'real' });
  const { errors } = await start(page, context);
  await addAlice(page);
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect(page.getByText('コピーしました', { exact: true })).toBeVisible();
  // 受け取った人が、コピーした文字列を Nostr ID として使うときの見立て：同じ人のカードが開く
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(ALICE_NPUB);
  await page.goto('/#/contacts');
  await page.goto(`/#/p/${copied}`);
  await expect(page.getByRole('heading', { name: 'Alice Example' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('連絡先カードの「共有」：コピーもできないときは、「コピーできません」を出す。共有シートは開かない', async ({ page, context }) => {
  await fakeBrowser(page, { share: 'ok', clipboard: 'denied' });
  const { errors } = await start(page, context);
  await addAlice(page);
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect(page.getByText('コピーできません', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__shares.length)).toBe(0);
  expect(errors).toEqual([]);
});
