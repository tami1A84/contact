// 鍵とセキュリティ：ログアウト、この端末からの削除、既存の秘密鍵の取り込み（バックアップを保存するまで完了にしない）。
// 仮想の認証器（CDP の WebAuthn）で動かす。秘密鍵は、テストの中だけに置く。
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { schnorr } from '@noble/curves/secp256k1.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { hexFromNsec } from '../../app/bech32.js';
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
  await page.getByRole('button', { name: '秘密鍵を取り込む' }).click();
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

  await page.getByRole('button', { name: '既存のキーではじめる' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'パスキーでサインイン' }).click();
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

  await page.getByRole('button', { name: '既存のキーではじめる' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'パスキーでサインイン' }).click();
  const choice = page.getByRole('dialog');
  await expect(choice).toContainText('この端末には、このパスキーの鍵の情報がありません');
  await choice.getByRole('button', { name: 'このパスキーの鍵で始める' }).click();
  await choice.getByRole('button', { name: '始める', exact: true }).click();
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
  await expect(dialog).toContainText('ファイルを保存すると、「完了」を押せます');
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
  await page.getByRole('button', { name: '秘密鍵を取り込む' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await fits()).toBe(true);
});

// 初回の画面の「既存のキーではじめる」→「秘密鍵を取り込む」：鍵とセキュリティと同じ取り込みのシートを開く
async function openImportFromWelcome(page) {
  await page.goto('/');
  await page.getByRole('button', { name: '既存のキーではじめる' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '秘密鍵を取り込む' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('秘密鍵を取り込む');
  return dialog;
}

test('初回の画面から既存のキーではじめる：バックアップを保存してから完了し、一覧に入る', async ({ page, context }) => {
  const errors = trackErrors(page);
  await useAuthenticator(context, page);
  const dialog = await openImportFromWelcome(page);

  await dialog.getByLabel('秘密鍵').fill(IMPORTED_HEX);
  await dialog.getByRole('button', { name: 'パスキーで取り込む' }).click();
  await expect(dialog.getByRole('button', { name: '完了' })).toBeDisabled();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'バックアップを保存' }).click(),
  ]);
  expect(readFileSync(await download.path(), 'utf8')).not.toContain(IMPORTED_HEX);
  await expect(dialog.getByRole('button', { name: '完了' })).toBeEnabled();
  await dialog.getByRole('button', { name: '完了' }).click();

  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  const stored = await keyInfoOf(page);
  expect(stored.pubkey).toBe(IMPORTED.pubkey);
  expect(stored.wrapped).toBeTruthy();
  const everything = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(everything).not.toContain(IMPORTED_HEX);
  expect(errors).toEqual([]);
});

test('初回の画面から既存のキーではじめる：形の合わない文字は取り込まず、やめると何も残らない', async ({ page, context }) => {
  await useAuthenticator(context, page);
  const dialog = await openImportFromWelcome(page);

  await dialog.getByLabel('秘密鍵').fill('nsec1xyz');
  await dialog.getByRole('button', { name: 'パスキーで取り込む' }).click();
  await expect(dialog).toContainText('秘密鍵の形ではありません');
  await dialog.getByRole('button', { name: 'やめる' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toBeVisible();
  expect(await keyInfoOf(page)).toBeNull();
});

// 秘密鍵の書き出し：警告を出し、Face IDで確認してから表示する。保存はしない。画面を離れると消える
async function openExport(page) {
  await page.getByRole('button', { name: '秘密鍵を書き出す' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('表示する前に、Face IDで確認します');
  return dialog;
}

test('秘密鍵を書き出す：Face IDの確認のあとだけ表示し、保存せず、閉じると消える', async ({ page, context }) => {
  const errors = trackErrors(page);
  await useAuthenticator(context, page);
  const account = await startAccount(page);
  await openKeys(page);

  const dialog = await openExport(page);
  await expect(page.locator('.keys-secret')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Face IDで確認して表示' }).click();
  const nsec = (await dialog.locator('.keys-secret').textContent()) ?? '';
  expect(nsec).toMatch(/^nsec1/);
  // 表示された秘密鍵は、このアカウントの鍵
  const hex = hexFromNsec(nsec);
  expect(bytesToHex(schnorr.getPublicKey(hexToBytes(hex)))).toBe(account.pubkey);
  // 端末の情報には残らない
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toContain(nsec);
  expect(stored).not.toContain(hex);

  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(page.locator('.keys-secret')).toHaveCount(0);
  expect(await page.content()).not.toContain(nsec);
  expect(errors).toEqual([]);
});

test('秘密鍵を書き出す：画面を離れると、表示した値は消える', async ({ page, context }) => {
  await useAuthenticator(context, page);
  await startAccount(page);
  await openKeys(page);

  const dialog = await openExport(page);
  await dialog.getByRole('button', { name: 'Face IDで確認して表示' }).click();
  const nsec = (await dialog.locator('.keys-secret').textContent()) ?? '';
  expect(nsec).toMatch(/^nsec1/);

  await page.evaluate(() => {
    location.hash = '#/lists';
  });
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  expect(await page.content()).not.toContain(nsec);

  // 開き直すと、確認の前の画面に戻る
  await openKeys(page);
  await openExport(page);
  await expect(page.locator('.keys-secret')).toHaveCount(0);
});

test('秘密鍵のコピー：コピーボタンで、表示した値をクリップボードへ入れる', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:4173' });
  await useAuthenticator(context, page);
  await startAccount(page);
  await openKeys(page);

  const dialog = await openExport(page);
  await dialog.getByRole('button', { name: 'Face IDで確認して表示' }).click();
  const nsec = (await dialog.locator('.keys-secret').textContent()) ?? '';
  await dialog.getByRole('button', { name: 'コピー', exact: true }).click();
  await expect(dialog).toContainText('コピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(nsec);
});

test('秘密鍵の表示は、横にはみ出さない（書き出したシートでも）', async ({ page, context }) => {
  await useAuthenticator(context, page);
  await startAccount(page);
  await openKeys(page);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

  const dialog = await openExport(page);
  expect(await fits()).toBe(true);
  await dialog.getByRole('button', { name: 'Face IDで確認して表示' }).click();
  await expect(dialog.locator('.keys-secret')).toBeVisible();
  expect(await fits()).toBe(true);
});
