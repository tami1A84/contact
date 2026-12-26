// パスキーの流れ（flow.passkey-signin）。Chromium の仮想の認証器で、Face IDの代わりに確認する
import { expect, test } from '@playwright/test';
import { forgetThisDevice, keyInfoOf, startAccount, trackErrors, useAuthenticator } from '../support/passkey-helpers.mjs';

const hex = (ch) => ch.repeat(64);

// 起動後の読み込みは、リレーにつながない（テストの外へ出さない）。つながらないので、一覧は「読めなかった」を出す
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket(/^wss:\/\//, (ws) => ws.close());
});

test('パスキーで始めると一覧へ進み、次に開いたときは確認なしで一覧に入る', async ({ page, context }) => {
  const errors = trackErrors(page);
  await useAuthenticator(context, page);
  const first = await startAccount(page);
  expect(first.pubkey).toMatch(/^[0-9a-f]{64}$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toHaveCount(0);
  expect((await keyInfoOf(page)).pubkey).toBe(first.pubkey);
  expect(errors).toEqual([]);
});

test('この端末の情報がないとき、同じパスキーで同じアカウントに戻る', async ({ page, context }) => {
  const errors = trackErrors(page);
  await useAuthenticator(context, page);
  const first = await startAccount(page);
  await forgetThisDevice(page);
  await page.reload();
  await page.getByRole('button', { name: '既存のキーではじめる' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'パスキーでサインイン' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('この端末には、このパスキーの鍵の情報がありません');
  await dialog.getByRole('button', { name: 'このパスキーの鍵で始める' }).click();
  await expect(dialog).toContainText('以前、別の鍵を取り込んで使っていた場合は、別のアカウントになります');
  await dialog.getByRole('button', { name: '始める', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  expect((await keyInfoOf(page)).pubkey).toBe(first.pubkey);
  expect(errors).toEqual([]);
});

test('バックアップのファイルで戻す。別のパスキーのファイルは受け付けない', async ({ page, context }) => {
  await useAuthenticator(context, page);
  const first = await startAccount(page);
  await forgetThisDevice(page);
  await page.reload();
  await page.getByRole('button', { name: '既存のキーではじめる' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'パスキーでサインイン' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('この端末には、このパスキーの鍵の情報がありません');

  const other = { ...first, credentialId: 'cd'.repeat(32) };
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'other.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(other)),
  });
  await expect(dialog).toContainText('このパスキーのバックアップではありません');

  await dialog.locator('input[type=file]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(first)),
  });
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  expect((await keyInfoOf(page)).pubkey).toBe(first.pubkey);
});

test('同じパスキーに複数のアカウントがあるときは、選んだものを開く', async ({ page, context }) => {
  await useAuthenticator(context, page);
  await startAccount(page);
  const [first] = await page.evaluate(() => JSON.parse(localStorage.getItem('nosskey_accounts')));
  const second = { ...first, pubkey: hex('e'), username: '別のアカウント' };
  await page.evaluate((entry) => {
    const registry = JSON.parse(localStorage.getItem('nosskey_accounts') ?? '[]');
    localStorage.setItem('nosskey_accounts', JSON.stringify([...registry, entry]));
    localStorage.removeItem('nosskey_keyinfo');
  }, second);
  await page.reload();
  await page.getByRole('button', { name: '既存のキーではじめる' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'パスキーでサインイン' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('アカウントを選ぶ');
  await dialog.getByRole('button', { name: /別のアカウント/ }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  expect((await keyInfoOf(page)).pubkey).toBe(hex('e'));
});

test('PRFに対応しないパスキーでは、作ろうとしたときに理由を出す', async ({ page, context }) => {
  await useAuthenticator(context, page, { hasPrf: false });
  await page.goto('/');
  await page.getByRole('button', { name: 'パスキーで始める' }).click();
  await expect(page.getByText('このパスキーでは鍵を開けません。別のパスキーか、iOS 18以降のiPhoneでお試しください。')).toBeVisible();
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toBeVisible();
  expect(await keyInfoOf(page)).toBeNull();
});

test('IPアドレスで開いたときは、パスキーを出さず、https で開くよう伝える', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/');
  await expect(page.getByText('パスキーは、https でつないだときだけ使えます')).toBeVisible();
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toHaveCount(0);
});
