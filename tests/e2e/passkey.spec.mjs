// パスキーの流れ（flow.passkey-signin）。Chromium の仮想の認証器で、Face IDの代わりに確認する
import { expect, test } from '@playwright/test';

const hex = (ch) => ch.repeat(64);

function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function useAuthenticator(context, page, { hasPrf = true } = {}) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf,
    },
  });
  return cdp;
}

const keyInfoOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('nosskey_keyinfo') ?? 'null'));

// 新しい端末の見立て：この端末に残っている鍵の情報と登録簿を消す（パスキーは残る）
async function forgetThisDevice(page) {
  await page.evaluate(() => {
    localStorage.removeItem('nosskey_keyinfo');
    localStorage.removeItem('nosskey_accounts');
  });
}

async function startAccount(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'パスキーで始める' }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  return keyInfoOf(page);
}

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
  await page.getByRole('button', { name: 'パスキーでログイン' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('この端末にはアカウントの情報がありません');
  await dialog.getByRole('button', { name: 'このパスキーで開く' }).click();
  await expect(dialog).toContainText('以前、別の鍵を取り込んで使っていた場合は、別のアカウントになります');
  await dialog.getByRole('button', { name: '開く', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  expect((await keyInfoOf(page)).pubkey).toBe(first.pubkey);
  expect(errors).toEqual([]);
});

test('バックアップのファイルで戻す。別のパスキーのファイルは受け付けない', async ({ page, context }) => {
  await useAuthenticator(context, page);
  const first = await startAccount(page);
  await forgetThisDevice(page);
  await page.reload();
  await page.getByRole('button', { name: 'パスキーでログイン' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('この端末にはアカウントの情報がありません');

  const other = { ...first, credentialId: 'cd'.repeat(32) };
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'other.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(other)),
  });
  await expect(dialog).toContainText('このバックアップは、このパスキーのものではありません');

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
  await page.getByRole('button', { name: 'パスキーでログイン' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('どのアカウントで開きますか');
  await dialog.getByRole('button', { name: /別のアカウント/ }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  expect((await keyInfoOf(page)).pubkey).toBe(hex('e'));
});

test('PRFに対応しない端末では、作ろうとしたときに理由を出す', async ({ page, context }) => {
  await useAuthenticator(context, page, { hasPrf: false });
  await page.goto('/');
  await page.getByRole('button', { name: 'パスキーで始める' }).click();
  await expect(page.getByText('このiPhoneでは使えません。iOS 18以降が必要です')).toBeVisible();
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toBeVisible();
  expect(await keyInfoOf(page)).toBeNull();
});

test('IPアドレスで開いたときは、パスキーを出さず、https で開くよう伝える', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/');
  await expect(page.getByText('パスキーは、https でつないだときだけ使えます')).toBeVisible();
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toHaveCount(0);
});
