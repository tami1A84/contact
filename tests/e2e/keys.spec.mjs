// 鍵とセキュリティ：ログアウト、この端末からの削除、既存の秘密鍵の取り込み（バックアップを保存するまで完了にしない）。
// 仮想の認証器（CDP の WebAuthn）で動かす。秘密鍵は、テストの中だけに置く。
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { keyFromSeed } from '../support/signing.mjs';
import { forgetThisDevice, keyInfoOf, startAccount, trackErrors, useAuthenticator } from '../support/passkey-helpers.mjs';

const IMPORTED = keyFromSeed(0x77);
const IMPORTED_HEX = Buffer.from(IMPORTED.sk).toString('hex');

async function openKeys(page) {
  await page.goto('/#/me');
  await page.getByRole('link', { name: '鍵とセキュリティ' }).click();
  await expect(page.getByText('公開鍵（16進）')).toBeVisible();
}

// 取り込みの入力欄に貼り付けて、パスキーで取り込む。結果のシートを返す
async function submitSecret(page, secret) {
  await page.getByRole('button', { name: '既存の鍵を取り込む' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('秘密鍵').fill(secret);
  await dialog.getByRole('button', { name: 'パスキーで取り込む' }).click();
  return dialog;
}

// 取り込んで、バックアップを保存し、完了まで行く（一覧に入る）
async function importAndComplete(page) {
  const dialog = await submitSecret(page, IMPORTED_HEX);
  await expect(dialog.getByRole('button', { name: '完了' })).toBeDisabled();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'バックアップを保存' }).click(),
  ]);
  await expect(dialog.getByRole('button', { name: '完了' })).toBeEnabled();
  await dialog.getByRole('button', { name: '完了' }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  return download;
}

// この spec の中では、リレーにはつながない（テストの外へ出さない）。読み込みは、つながらないことで「読めなかった」を出す
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket(/^wss:\/\//, (ws) => ws.close());
});

test('ログアウトすると初回の画面に戻り、同じパスキーでまた一覧に入る', async ({ page, context }) => {
  const errors = trackErrors(page);
  await useAuthenticator(context, page);
  const first = await startAccount(page);
  await openKeys(page);
  await expect(page.getByText(first.pubkey)).toBeVisible();

  await page.getByRole('button', { name: 'この端末からログアウト' }).click();
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toBeVisible();
  expect(await keyInfoOf(page)).toBeNull();

  await page.getByRole('button', { name: 'パスキーでログイン' }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  expect((await keyInfoOf(page)).pubkey).toBe(first.pubkey);
  expect(errors).toEqual([]);
});

test('この端末から削除しても、同じパスキーで開き直せる', async ({ page, context }) => {
  const errors = trackErrors(page);
  await useAuthenticator(context, page);
  const first = await startAccount(page);
  await openKeys(page);

  await page.getByRole('button', { name: 'この端末からアカウントを削除' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('パスキーは消えない');
  await dialog.getByRole('button', { name: 'アカウントを削除' }).click();
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toBeVisible();
  const registry = (await page.evaluate(() => localStorage.getItem('nosskey_accounts'))) ?? '';
  expect(registry).not.toContain(first.pubkey);

  await page.getByRole('button', { name: 'パスキーでログイン' }).click();
  const choice = page.getByRole('dialog');
  await expect(choice).toContainText('この端末にはアカウントの情報がありません');
  await choice.getByRole('button', { name: 'このパスキーで開く' }).click();
  await choice.getByRole('button', { name: '開く', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  expect((await keyInfoOf(page)).pubkey).toBe(first.pubkey);
  expect(errors).toEqual([]);
});

test('秘密鍵を取り込む：バックアップを保存するまで完了できず、秘密鍵は平文で残らない', async ({ page, context }) => {
  const errors = trackErrors(page);
  await useAuthenticator(context, page);
  await startAccount(page);
  await openKeys(page);

  const dialog = await submitSecret(page, IMPORTED_HEX);
  await expect(dialog).toContainText('ファイルを保存するまで、完了にはなりません');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'バックアップを保存' }).click(),
  ]);
  const file = readFileSync(await download.path(), 'utf8');
  expect(file).not.toContain(IMPORTED_HEX);
  const backup = JSON.parse(file);
  expect(backup.pubkey).toBe(IMPORTED.pubkey);
  expect(backup.wrapped?.alg).toBe('nip44-v2');

  await dialog.getByRole('button', { name: '完了' }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  const stored = await keyInfoOf(page);
  expect(stored.pubkey).toBe(IMPORTED.pubkey);
  expect(stored.wrapped).toBeTruthy();
  const everything = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(everything).not.toContain(IMPORTED_HEX);
  expect(errors).toEqual([]);
});

test('形の合わない文字や、この端末にある鍵は取り込まない', async ({ page, context }) => {
  const errors = trackErrors(page);
  await useAuthenticator(context, page);
  await startAccount(page);
  await openKeys(page);

  const dialog = await submitSecret(page, 'nsec1xyz');
  await expect(dialog).toContainText('秘密鍵の形ではありません');
  await dialog.getByRole('button', { name: 'やめる' }).click();

  await importAndComplete(page);
  await openKeys(page);
  const again = await submitSecret(page, IMPORTED_HEX);
  await expect(again).toContainText('この鍵は、この端末にもうあります');
  await expect(again.getByRole('button', { name: '完了' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('取り込んだ鍵を消すときは、バックアップがないと戻せないと伝え、やめれば残る', async ({ page, context }) => {
  const errors = trackErrors(page);
  await useAuthenticator(context, page);
  await startAccount(page);
  await openKeys(page);
  await importAndComplete(page);
  await openKeys(page);

  await page.getByRole('button', { name: 'この端末からアカウントを削除' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('バックアップのファイルがないと戻せません');
  await dialog.getByRole('button', { name: 'やめる' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await keyInfoOf(page)).pubkey).toBe(IMPORTED.pubkey);
  expect(errors).toEqual([]);
});

test('鍵とセキュリティの画面は、横にはみ出さない（取り込みのシートを開いたときも）', async ({ page, context }) => {
  await useAuthenticator(context, page);
  await startAccount(page);
  await openKeys(page);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: '既存の鍵を取り込む' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await fits()).toBe(true);
});
