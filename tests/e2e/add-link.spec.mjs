// 追加のリンク（#/add/<Nostr ID>）：開くと、その Nostr ID を入れた追加の画面が出る。書き込みは「追加」を押したときだけ。
// 鍵がないときに開いたら、初回の画面を出し、鍵ができたあとに追加の画面を開く（同じタブの中だけ覚える）。
// リレーは stateful な代わり。インデクサー（directory.yabu.me）には、EVENT を送らないことも確かめる。
import { expect, test } from '@playwright/test';
import { npubFromHex } from '../../app/bech32.js';
import { keyInfoOf, startAccount, trackErrors, useAuthenticator } from '../support/passkey-helpers.mjs';
import { savedEvents, statefulRelay, stubRelays } from '../support/relay-mock.mjs';
import { keyFromSeed } from '../support/signing.mjs';

const ALICE = keyFromSeed(0x61).pubkey;
const ALICE_NPUB = npubFromHex(ALICE);
const INDEXER = 'directory.yabu.me';
const FALLBACK = 'yabu.me';
const ADDING = 'リンクから開いた人を連絡先に追加します';
const FIELD = 'Nostr ID または公開鍵';

async function setup(page, context) {
  const yabu = statefulRelay();
  const indexer = statefulRelay();
  const errors = trackErrors(page);
  await stubRelays(page, { [INDEXER]: indexer.handler, [FALLBACK]: yabu.handler });
  await useAuthenticator(context, page);
  return { errors, yabu, indexer };
}

test('鍵があるとき：リンクを開くと、Nostr ID を入れた追加の画面が出る。URL は #/contacts になり、「追加」を押すまで書かない', async ({
  page,
  context,
}, testInfo) => {
  const { errors, yabu, indexer } = await setup(page, context);
  await startAccount(page);
  const me = await keyInfoOf(page);
  await page.goto(`/#/add/${ALICE_NPUB}`);

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '連絡先に追加' })).toBeVisible();
  await expect(dialog).toContainText(ADDING);
  await expect(dialog.getByRole('textbox', { name: FIELD })).toHaveValue(ALICE_NPUB);
  await expect(page).toHaveURL(/#\/contacts$/);
  await page.screenshot({ path: testInfo.outputPath('add-link-sheet.png') });
  // 開いただけでは、何も書かない
  expect(savedEvents(yabu, { kind: 3, pubkey: me.pubkey })).toEqual([]);

  await dialog.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const [contacts] = savedEvents(yabu, { kind: 3, pubkey: me.pubkey });
  expect(contacts.tags).toEqual([['p', ALICE]]);
  expect(indexer.messages).not.toContain('EVENT');
  expect(errors).toEqual([]);
});

test('鍵がないとき：リンクを開いても、先に初回の画面を出す。鍵ができたら、追加の画面を開く（書き込みは「追加」を押してから）', async ({
  page,
  context,
}, testInfo) => {
  const { errors, yabu } = await setup(page, context);
  await page.goto(`/#/add/${ALICE_NPUB}`);
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/contacts$/);
  await page.screenshot({ path: testInfo.outputPath('add-link-welcome.png') });

  await page.getByRole('button', { name: 'パスキーで始める' }).click();
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(ADDING);
  await expect(dialog.getByRole('textbox', { name: FIELD })).toHaveValue(ALICE_NPUB);
  const me = await keyInfoOf(page);
  expect(savedEvents(yabu, { kind: 3, pubkey: me.pubkey })).toEqual([]);

  await dialog.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const [contacts] = savedEvents(yabu, { kind: 3, pubkey: me.pubkey });
  expect(contacts.tags).toEqual([['p', ALICE]]);
  expect(errors).toEqual([]);
});

test('覚えたリンクは一度だけ開く：やめたあとに読み直しても、追加の画面は出ない', async ({ page, context }) => {
  const { errors } = await setup(page, context);
  await startAccount(page);
  await page.goto(`/#/add/${ALICE_NPUB}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox', { name: FIELD })).toHaveValue(ALICE_NPUB);
  await dialog.getByRole('button', { name: 'やめる', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.reload();
  // 一覧（連絡先）の画面が組めてから確かめる（起動のときに、覚えたものを開き直さないこと）
  await expect(page.locator('footer.dock')).toBeVisible();
  await expect(page).toHaveURL(/#\/contacts$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Nostr ID として読めないリンクは、追加の画面を出さず、一覧の画面へ置き換える', async ({ page, context }) => {
  const { errors } = await setup(page, context);
  await startAccount(page);
  await page.goto('/#/add/npub1broken');
  await expect(page).toHaveURL(/#\/contacts$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});
