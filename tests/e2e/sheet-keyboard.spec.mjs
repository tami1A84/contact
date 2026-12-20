// キーボードが出たときのシート（マイカードの編集）。Chromium にはキーボードが出ないので、見えている場所（visualViewport）を差し替えて、
// iPhone で出るのと同じ形を模す（見えている場所が縮み、画面の高さ（innerHeight）は変わらない）。実機の動きは、ここでは確かめられない。
import { expect, test } from '@playwright/test';
import { startAccount, trackErrors, useAuthenticator } from '../support/passkey-helpers.mjs';
import { statefulRelay, stubRelays } from '../support/relay-mock.mjs';

const INDEXER = 'directory.yabu.me';
const FALLBACK = 'yabu.me';
const KEYBOARD = 300; // キーボードの高さの目安（px）

test('キーボードが出ても、マイカードの編集のシートは見えている場所の中に収まり、名前の欄が隠れない。閉じたら元の位置に戻る', async ({
  page,
  context,
}, testInfo) => {
  await page.addInitScript(() => {
    // 見えている場所の高さは、画面の高さ（今の innerHeight）からキーボードの分を引いたもの
    const viewport = new EventTarget();
    let keyboard = 0;
    Object.assign(viewport, { offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1, width: innerWidth });
    Object.defineProperty(viewport, 'height', { configurable: true, get: () => innerHeight - keyboard });
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => viewport });
    window.__keyboard = (px) => {
      keyboard = px;
      viewport.dispatchEvent(new Event('resize'));
    };
  });
  const errors = trackErrors(page);
  const yabu = statefulRelay();
  const indexer = statefulRelay();
  await stubRelays(page, { [INDEXER]: indexer.handler, [FALLBACK]: yabu.handler });
  await useAuthenticator(context, page);
  const me = await startAccount(page);

  await page.goto('/#/me');
  const card = await page.evaluate(
    async (template) => (await import('/app/passkey.js')).signWithCurrentKey(template),
    { kind: 0, created_at: Math.floor(Date.now() / 1000) - 60, tags: [], content: JSON.stringify({ name: '太郎', about: 'はじめまして' }) },
  );
  yabu.store.set(`${me.pubkey}:0`, card);
  await page.reload();
  await expect(page.getByRole('heading', { name: '太郎' })).toBeVisible();

  await page.getByRole('button', { name: '編集', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: 'マイカードを編集' })).toBeVisible();
  // 開くときの動き（下からのスライド）が終わってから測る
  await expect.poll(() => sheet.evaluate((el) => el.getAnimations().length)).toBe(0);
  const screenHeight = await page.evaluate(() => innerHeight);

  // キーボードが出ていないときは、見えている場所が画面と同じ（シートの合わせ方は、既定のまま）
  expect(await page.evaluate(() => visualViewport.height + visualViewport.offsetTop - innerHeight)).toBe(0);
  // そのときは、今までどおり画面の下に付く
  const closed = await sheet.boundingBox();
  expect(Math.abs(closed.y + closed.height - screenHeight)).toBeLessThan(1);

  // 名前の欄に入れる → キーボードが出る（見えている場所が縮む）
  const name = sheet.getByRole('textbox', { name: '名前' });
  await name.click();
  await page.evaluate((px) => window.__keyboard(px), KEYBOARD);
  const view = await page.evaluate(() => ({ top: visualViewport.offsetTop, bottom: visualViewport.offsetTop + visualViewport.height }));
  await page.screenshot({ path: testInfo.outputPath('05-keyboard-open.png') }); // 失敗のときも、この画面を残す
  const open = await sheet.boundingBox();
  const field = await name.boundingBox();
  expect(open.y).toBeGreaterThanOrEqual(view.top);
  expect(open.y + open.height).toBeLessThanOrEqual(view.bottom + 0.5);
  expect(field.y).toBeGreaterThanOrEqual(view.top);
  expect(field.y + field.height).toBeLessThanOrEqual(view.bottom);

  // キーボードが閉じたら、元の位置に戻る
  await page.evaluate(() => window.__keyboard(0));
  const reopened = await sheet.boundingBox();
  expect(Math.abs(reopened.y + reopened.height - screenHeight)).toBeLessThan(1);
  expect(errors).toEqual([]);
});
