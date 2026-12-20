// マイカードの編集のページ（#/me/edit）。下から出るシートではなく、ひとつの画面で開く。
// やめる・戻るでは何も送らず、入れた中身は残らない。保存したときだけ、変えた項目を送ってマイカードに戻る。
// 直接開いたときは、編集の続きではないので、マイカードに戻す。
import { expect, test } from '@playwright/test';
import { startAccount, trackErrors, useAuthenticator } from '../support/passkey-helpers.mjs';
import { statefulRelay, stubRelays } from '../support/relay-mock.mjs';

const INDEXER = 'directory.yabu.me';
const FALLBACK = 'yabu.me';
const ON_CARD = /#\/me$/;
const ON_EDIT = /#\/me\/edit$/;

// リレーを立ててから、パスキーでアカウントを作る（この後の書き込みは、このアカウントの署名）
async function start(page, context) {
  const errors = trackErrors(page);
  const yabu = statefulRelay();
  const indexer = statefulRelay();
  await stubRelays(page, { [INDEXER]: indexer.handler, [FALLBACK]: yabu.handler });
  await useAuthenticator(context, page);
  const me = await startAccount(page);
  return { errors, yabu, me };
}

// マイカード（kind:0）を置いて、マイカードの画面で読み直す
async function putMyCard(page, yabu, me, content) {
  await page.goto('/#/me');
  const card = await page.evaluate(
    async (template) => (await import('/app/passkey.js')).signWithCurrentKey(template),
    { kind: 0, created_at: Math.floor(Date.now() / 1000) - 60, tags: [], content: JSON.stringify(content) },
  );
  yabu.store.set(`${me.pubkey}:0`, card);
  await page.reload();
  await expect(page.getByRole('heading', { name: content.name })).toBeVisible();
}

// マイカードの「編集」を押して、編集のページが開いたことを確かめる
async function openEditor(page) {
  await page.getByRole('button', { name: '編集', exact: true }).click();
  await expect(page).toHaveURL(ON_EDIT);
  await expect(page.getByRole('heading', { name: 'マイカードを編集' })).toBeVisible();
}

const nameField = (page) => page.getByRole('textbox', { name: '名前', exact: true });
const sentCards = (yabu, me) => yabu.published.filter((event) => event.kind === 0 && event.pubkey === me.pubkey);

test('マイカードの「編集」は、下から出るシートではなく、編集のページを開く。やめると、何も送らずにマイカードに戻り、入れた中身は残らない', async ({
  page,
  context,
}, testInfo) => {
  const { errors, yabu, me } = await start(page, context);
  await putMyCard(page, yabu, me, { name: '太郎', about: 'はじめまして' });

  await openEditor(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(nameField(page)).toHaveValue('太郎');
  await expect(page.getByRole('textbox', { name: '自己紹介', exact: true })).toHaveValue('はじめまして');
  await page.screenshot({ path: testInfo.outputPath('01-edit-page.png') });

  await nameField(page).fill('次郎');
  await page.getByRole('button', { name: 'やめる', exact: true }).click();
  await expect(page).toHaveURL(ON_CARD);
  await expect(page.getByRole('heading', { name: '太郎' })).toBeVisible();
  expect(sentCards(yabu, me)).toHaveLength(0);

  // 開き直すと、変えた中身は残っていない
  await openEditor(page);
  await expect(nameField(page)).toHaveValue('太郎');
  expect(errors).toEqual([]);
});

test('マイカードの編集：ブラウザの戻る、画面左上の「マイカード」で戻ると、保存せずに戻り、中身は残らない', async ({ page, context }) => {
  const { errors, yabu, me } = await start(page, context);
  await putMyCard(page, yabu, me, { name: '太郎' });

  await openEditor(page);
  await nameField(page).fill('次郎');
  await page.goBack();
  await expect(page).toHaveURL(ON_CARD);
  await expect(page.getByRole('heading', { name: '太郎' })).toBeVisible();
  expect(sentCards(yabu, me)).toHaveLength(0);

  await openEditor(page);
  await nameField(page).fill('次郎');
  await page.getByRole('button', { name: 'マイカード', exact: true }).click();
  await expect(page).toHaveURL(ON_CARD);
  expect(sentCards(yabu, me)).toHaveLength(0);

  await openEditor(page);
  await expect(nameField(page)).toHaveValue('太郎');
  expect(errors).toEqual([]);
});

test('マイカードの編集：直接開いたときは、編集の続きではないので、マイカードに戻す', async ({ page, context }) => {
  const { errors, yabu, me } = await start(page, context);
  await putMyCard(page, yabu, me, { name: '太郎' });

  await page.goto('/#/me/edit');
  await expect(page).toHaveURL(ON_CARD);
  await expect(page.getByRole('heading', { name: '太郎' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'マイカードを編集' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('マイカードの編集：保存すると、マイカードに戻り、新しい名前が出る。送るのは変えた項目だけ（ほかの項目は残る）', async ({
  page,
  context,
}, testInfo) => {
  const { errors, yabu, me } = await start(page, context);
  await putMyCard(page, yabu, me, { name: '太郎', about: 'はじめまして', custom: { keep: [1] } });

  await openEditor(page);
  await nameField(page).fill('次郎');
  await page.screenshot({ path: testInfo.outputPath('02-edit-changed.png') });
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveURL(ON_CARD);
  await expect(page.getByRole('heading', { name: '次郎' })).toBeVisible();
  await expect.poll(() => sentCards(yabu, me).length).toBe(1);
  expect(JSON.parse(sentCards(yabu, me)[0].content)).toEqual({ name: '次郎', about: 'はじめまして', custom: { keep: [1] } });
  await page.screenshot({ path: testInfo.outputPath('03-after-save.png') });
  expect(errors).toEqual([]);
});
