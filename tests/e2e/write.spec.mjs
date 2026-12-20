// 書き込み（flow.contacts-write）：連絡先の追加・削除、リストの作成と入れ替え。
// パスキーは Chromium の仮想の認証器（Face ID の代わり）。リレーは stateful な代わりで、送られた EVENT の署名を確かめてから保存する。
// インデクサー（directory.yabu.me）には、EVENT を送らないことも確かめる（オーナーの指定）。
import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { startAccount, trackErrors, useAuthenticator } from '../support/passkey-helpers.mjs';
import { savedEvents, statefulRelay, stubRelays } from '../support/relay-mock.mjs';
import { keyFromSeed } from '../support/signing.mjs';

const ALICE = keyFromSeed(0x61).pubkey;
const BOB = keyFromSeed(0x62).pubkey;
const INDEXER = 'directory.yabu.me';
const FALLBACK = 'yabu.me';
const OWN = 'own.example.test'; // ご自身の書き込み用リレー（ご自身の kind:10002 の write に入れる）
const PUBLIC_NOTICE = '連絡先は公開されます';
const REFUSED = 'どのリレーも受け付けませんでした。少し待ってから、もう一度お試しください';
const NO_READ = 'リレーから最新を読めなかったので、書き込みませんでした。少し待ってから、もう一度お試しください';

// リレーを立ててから、パスキーでアカウントを作る（この後の書き込みは、このアカウントの署名）
async function start(
  page,
  context,
  { yabu = statefulRelay(), indexer = statefulRelay(), yabuHandler = null, own = null } = {},
) {
  const errors = trackErrors(page);
  const relays = { [INDEXER]: indexer.handler, [FALLBACK]: yabuHandler ?? yabu.handler };
  if (own) relays[OWN] = own.handler;
  await stubRelays(page, relays);
  await useAuthenticator(context, page);
  const me = await startAccount(page);
  return { errors, yabu, indexer, own, me };
}

// 連絡先の一覧の下の「連絡先に追加」（dock）を開く
async function openDockAdd(page) {
  await page.locator('footer.dock').getByRole('button', { name: '連絡先に追加' }).click();
  return page.getByRole('dialog');
}

async function addByKey(page, key) {
  await page.goto('/#/contacts');
  const dialog = await openDockAdd(page);
  await dialog.getByRole('textbox', { name: 'Nostr ID または公開鍵' }).fill(key);
  await dialog.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('最初の連絡先：「連絡先は公開されます」を伝え、署名した kind:3 を読み先に送る。インデクサーには送らない', async ({
  page,
  context,
}) => {
  const { errors, yabu, indexer, me } = await start(page, context);
  await page.goto('/#/contacts');
  await page.locator('section.empty').getByRole('button', { name: '連絡先に追加' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '連絡先に追加' })).toBeVisible();
  await expect(dialog).toContainText(PUBLIC_NOTICE);
  await dialog.getByRole('textbox', { name: 'Nostr ID または公開鍵' }).fill(ALICE);
  await dialog.getByRole('button', { name: '追加', exact: true }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('a[href^="#/p/"]')).toHaveCount(1);
  const [contacts] = savedEvents(yabu, { kind: 3, pubkey: me.pubkey });
  expect(contacts.tags).toEqual([['p', ALICE]]);
  expect(contacts.content).toBe('');
  expect(indexer.messages).not.toContain('EVENT');
  expect(errors).toEqual([]);
});

test('最後の1人を外すときは、人数（1人から0人）を出して確認してから送る', async ({ page, context }, testInfo) => {
  const { errors, yabu, me } = await start(page, context);
  await addByKey(page, ALICE);
  await page.locator('a[href^="#/p/"]').click();
  // 連絡先に入っている人のカード：下に「連絡先から削除」。写真の上なので、文字は白（on-media）
  await expect(page.getByRole('button', { name: '連絡先から削除' })).toBeVisible();
  await expect(page.getByRole('button', { name: '連絡先から削除' })).toHaveCSS('color', 'rgb(255, 255, 255)');
  await page.screenshot({ path: testInfo.outputPath('write-card-contact.png'), fullPage: true });

  await page.getByRole('button', { name: 'その他' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '連絡先から削除' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '連絡先から削除しますか' })).toBeVisible();
  await dialog.getByRole('button', { name: '連絡先から削除', exact: true }).click();

  // 数字を出して止まる。この時点では、まだ何も送っていない
  await expect(dialog).toContainText('連絡先が1人から0人になります。');
  await page.screenshot({ path: testInfo.outputPath('write-shrink-confirm.png') });
  expect(savedEvents(yabu, { kind: 3, pubkey: me.pubkey })[0].tags).toEqual([['p', ALICE]]);

  await dialog.getByRole('button', { name: '減らして削除' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // 外した人のカードは開けないので、一覧へ戻る（空の案内に戻る）
  await expect(page).toHaveURL(/#\/contacts$/);
  await expect(page.locator('section.empty').getByRole('button', { name: '連絡先に追加' })).toBeVisible();
  expect(savedEvents(yabu, { kind: 3, pubkey: me.pubkey })[0].tags).toEqual([]);
  expect(errors).toEqual([]);
});

test('リストを作り、カードの「…」からリストに入れる。最後の1人を外すときも、人数を出して確認する', async ({
  page,
  context,
}, testInfo) => {
  const { errors, yabu, me } = await start(page, context);

  await page.goto('/#/lists');
  await page.getByRole('button', { name: 'リストを追加' }).click();
  const newList = page.getByRole('dialog');
  await newList.getByRole('textbox', { name: 'リスト名' }).fill('家族');
  await newList.getByRole('button', { name: '作る', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /家族/ })).toContainText('0');

  const [created] = savedEvents(yabu, { kind: 30000, pubkey: me.pubkey });
  const d = created.tags.find((tag) => tag[0] === 'd')[1];
  expect(d).toMatch(/^l-[0-9a-f]{24}$/);
  expect(created.tags).toEqual([
    ['d', d],
    ['title', '家族'],
  ]);
  expect(created.content).toBe('');

  // 連絡先に入れてから、カードの「…」でリストに入れる
  await addByKey(page, ALICE);
  await page.locator('a[href^="#/p/"]').click();
  await page.getByRole('button', { name: 'その他' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'リストに追加' }).click();
  const lists = page.getByRole('dialog');
  await expect(lists.getByRole('heading', { name: 'リストに追加' })).toBeVisible();
  const row = lists.getByRole('button', { name: /家族/ });
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toContainText('入っています');
  await page.screenshot({ path: testInfo.outputPath('write-list-added.png') });

  // 画面は先に変わるので、リレーに届いたかは、読み直して確かめる（poll）
  const listTags = () => savedEvents(yabu, { kind: 30000, pubkey: me.pubkey })[0]?.tags ?? [];
  await expect.poll(listTags).toEqual([
    ['d', d],
    ['title', '家族'],
    ['p', ALICE],
  ]);

  // 最後の1人を外す：人数を出し、「減らして送る」を押すまで送らない
  await row.click();
  await expect(lists).toContainText('リスト「家族」の人が1人から0人になります。');
  await page.screenshot({ path: testInfo.outputPath('write-list-shrink-confirm.png') });
  expect(listTags()).toHaveLength(3);
  await lists.getByRole('button', { name: '減らして送る' }).click();
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(listTags).toEqual([
    ['d', d],
    ['title', '家族'],
  ]);
  expect(errors).toEqual([]);
});

test('リレーが受け付けないときは、画面の変更を元に戻し、理由を出す。受け付けられたら、そのまま追加できる', async ({
  page,
  context,
}, testInfo) => {
  const yabu = statefulRelay();
  const { errors, me } = await start(page, context, { yabu });
  yabu.accept = false;

  await page.goto('/#/contacts');
  const first = await openDockAdd(page);
  await expect(first).toContainText(PUBLIC_NOTICE);
  await first.getByRole('textbox', { name: 'Nostr ID または公開鍵' }).fill(ALICE);
  await first.getByRole('button', { name: '追加', exact: true }).click();
  await expect(first).toContainText(REFUSED);
  await page.screenshot({ path: testInfo.outputPath('write-refused.png') });
  await first.getByRole('button', { name: 'やめる' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('a[href^="#/p/"]')).toHaveCount(0);
  expect(savedEvents(yabu, { kind: 3, pubkey: me.pubkey })).toEqual([]);

  // 受け付けられたら、そのまま追加できる。成功したあとは「公開されます」を出さない
  yabu.accept = true;
  const second = await openDockAdd(page);
  await expect(second).toContainText(PUBLIC_NOTICE);
  await second.getByRole('textbox', { name: 'Nostr ID または公開鍵' }).fill(ALICE);
  await second.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('a[href^="#/p/"]')).toHaveCount(1);

  const third = await openDockAdd(page);
  await expect(third.getByRole('heading', { name: '連絡先に追加' })).toBeVisible();
  await expect(third).not.toContainText(PUBLIC_NOTICE);
  await third.getByRole('button', { name: 'やめる' }).click();
  expect(errors).toEqual([]);
});

test('最新を読めなかったときは、書き込まずに、その旨を出す', async ({ page, context }) => {
  const indexer = statefulRelay();
  const errors = trackErrors(page);
  await stubRelays(page, { [INDEXER]: indexer.handler, [FALLBACK]: (ws) => ws.close() });
  await useAuthenticator(context, page);
  const me = await startAccount(page);
  expect(me.pubkey).toMatch(/^[0-9a-f]{64}$/);

  await page.goto('/#/contacts');
  const dialog = await openDockAdd(page);
  await dialog.getByRole('textbox', { name: 'Nostr ID または公開鍵' }).fill(ALICE);
  await dialog.getByRole('button', { name: '追加', exact: true }).click();
  await expect(dialog).toContainText(NO_READ);
  await expect(page.locator('a[href^="#/p/"]')).toHaveCount(0);
  expect(indexer.messages).not.toContain('EVENT');
  expect(errors).toEqual([]);
});

test('ご自身の書き込み用リレー（kind:10002 の write）と yabu.me に送る。インデクサーには送らない', async ({
  page,
  context,
}, testInfo) => {
  const own = statefulRelay();
  const { errors, yabu, indexer, me } = await start(page, context, { own });

  // ご自身のリレー一覧（kind:10002、write は OWN だけ）をインデクサーに置く。署名は、このアカウントの鍵で行う
  const relayList = await page.evaluate(
    async (template) => {
      const passkey = await import('/app/passkey.js');
      return passkey.signWithCurrentKey(template);
    },
    { kind: 10002, created_at: Math.floor(Date.now() / 1000), tags: [['r', `wss://${OWN}/`, 'write']], content: '' },
  );
  expect(relayList.pubkey).toBe(me.pubkey);
  indexer.store.set(`${me.pubkey}:10002`, relayList);

  await addByKey(page, ALICE);

  // 送った先：ご自身のリレーと yabu.me に1件ずつ（同じイベント）。インデクサーには EVENT が届いていない
  await expect.poll(() => savedEvents(own, { kind: 3, pubkey: me.pubkey })[0]?.tags ?? []).toEqual([['p', ALICE]]);
  expect(own.published).toHaveLength(1);
  expect(yabu.published).toHaveLength(1);
  expect(yabu.published[0].id).toBe(own.published[0].id);
  expect(indexer.published).toEqual([]);
  expect(indexer.messages).not.toContain('EVENT');

  // 読み直しても残る（自分の情報は、書いた先のご自身のリレーからも読む）
  await page.reload();
  const npub = await page.evaluate(async (key) => (await import('/app/format.js')).npubOf(key), ALICE);
  await expect(page.locator(`a[href="#/p/${npub}"]`)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('write-own-relay-added.png') });

  const summary = (event) => ({ id: event.id, kind: event.kind, pubkey: event.pubkey, tags: event.tags });
  await writeFile(
    testInfo.outputPath('destinations.json'),
    JSON.stringify(
      {
        owner_write_relays: [`wss://${OWN}/`],
        relay_list_event_id: relayList.id,
        published_to: {
          [`wss://${OWN}/`]: own.published.map(summary),
          'wss://yabu.me/': yabu.published.map(summary),
          'wss://directory.yabu.me/': indexer.published.map(summary),
        },
        stored_on_owner_relay: savedEvents(own, { kind: 3, pubkey: me.pubkey }).map(summary),
      },
      null,
      2,
    ),
  );
  expect(errors).toEqual([]);
});

test('ご自身の書き込み用リレーが新しい連絡先を受け付けなくても、yabu.me に届いたものは読み直しても一覧に残る（issue #24）', async ({
  page,
  context,
}, testInfo) => {
  const yabu = statefulRelay();
  const own = statefulRelay();
  const { errors, me, indexer } = await start(page, context, { yabu, own });
  // ご自身のリレー一覧：読みも書きも OWN だけ（yabu.me は入れない）。書き先には yabu.me も加わる
  const relayList = await page.evaluate(
    async (template) => (await import('/app/passkey.js')).signWithCurrentKey(template),
    {
      kind: 10002,
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ['r', `wss://${OWN}/`, 'read'],
        ['r', `wss://${OWN}/`, 'write'],
      ],
      content: '',
    },
  );
  indexer.store.set(`${me.pubkey}:10002`, relayList);

  await addByKey(page, ALICE);
  // 次の連絡先は、ご自身のリレーが受け付けない。yabu.me だけが受け付ける
  own.accept = false;
  await addByKey(page, BOB);
  await expect.poll(() => savedEvents(yabu, { kind: 3, pubkey: me.pubkey })[0]?.tags.length ?? 0).toBe(2);
  expect(savedEvents(own, { kind: 3, pubkey: me.pubkey })[0]?.tags).toEqual([['p', ALICE]]);

  // 読み直して、起動時の読みが終わってから数える（保存していたものでは判断しない）
  await page.reload();
  await expect
    .poll(() => page.evaluate(async () => (await import('/app/store.js')).getState().sync.status))
    .toBe('done');
  await expect(page.locator('a[href^="#/p/"]')).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath('write-yabu-only-kept.png'), fullPage: true });
  expect(errors).toEqual([]);
});

test('リストの名前を変える：「編集」から行を押して変える。中の人は残り、読み直しても残る。同じ名前では送らない', async ({
  page,
  context,
}, testInfo) => {
  const { errors, yabu, me } = await start(page, context);
  const listTags = () => savedEvents(yabu, { kind: 30000, pubkey: me.pubkey })[0]?.tags ?? [];

  // 家族を作り、ALICE を入れる（カードの「…」から）
  await page.goto('/#/lists');
  await page.getByRole('button', { name: 'リストを追加' }).click();
  const newList = page.getByRole('dialog');
  await newList.getByRole('textbox', { name: 'リスト名' }).fill('家族');
  await newList.getByRole('button', { name: '作る', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const d = savedEvents(yabu, { kind: 30000, pubkey: me.pubkey })[0].tags.find((tag) => tag[0] === 'd')[1];

  await addByKey(page, ALICE);
  await page.locator('a[href^="#/p/"]').click();
  await page.getByRole('button', { name: 'その他' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'リストに追加' }).click();
  const lists = page.getByRole('dialog');
  await lists.getByRole('button', { name: /家族/ }).click();
  await expect.poll(listTags).toEqual([
    ['d', d],
    ['title', '家族'],
    ['p', ALICE],
  ]);
  await lists.getByRole('button', { name: '閉じる', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // 「編集」にすると、行は名前を変える入口になる（ふつうの行は、開くリンク）
  await page.goto('/#/lists');
  await expect(page.getByRole('link', { name: /家族/ })).toBeVisible();
  await page.getByRole('button', { name: '編集', exact: true }).click();
  await expect(page.getByText('行を押すと名前を変えられます。右のつまみで並べ替えられます。')).toBeVisible();
  await expect(page.getByRole('link', { name: /家族/ })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('rename-edit-mode.png') });

  // 名前を開くと、今の名前が入っている。同じ名前では、送らずに伝える
  await page.locator('.cell--editing .cell__main', { hasText: '家族' }).click();
  const rename = page.getByRole('dialog');
  await expect(rename.getByRole('heading', { name: 'リストの名前を変える' })).toBeVisible();
  await expect(rename.getByRole('textbox', { name: 'リスト名' })).toHaveValue('家族');
  // シートの開く動きが終わってから撮る（開きかけを撮らないため）
  await page.waitForTimeout(900);
  await page.screenshot({ path: testInfo.outputPath('rename-sheet-open.png') });
  const before = listTags();
  await rename.getByRole('button', { name: '変える', exact: true }).click();
  await expect(rename).toContainText('名前は変わりません');
  // 組み直したシートは、開く動きをもう一度する。動きが終わってから撮る
  await page.waitForTimeout(900);
  await page.screenshot({ path: testInfo.outputPath('rename-same-name.png') });
  expect(listTags()).toEqual(before);

  // 名前を変えて送る。中の人は残り、画面にも新しい名前が出る
  await rename.getByRole('textbox', { name: 'リスト名' }).fill('家族・親戚');
  await rename.getByRole('button', { name: '変える', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.cell--editing .cell__main', { hasText: '家族・親戚' })).toBeVisible();
  await expect.poll(listTags).toEqual([
    ['d', d],
    ['title', '家族・親戚'],
    ['p', ALICE],
  ]);
  await page.screenshot({ path: testInfo.outputPath('rename-after-save.png') });

  // 「完了」で、行はまた開くリンクになる。読み直しても、新しい名前と中の人が残る
  await page.getByRole('button', { name: '完了', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('link', { name: /家族・親戚/ })).toContainText('1');
  await page.screenshot({ path: testInfo.outputPath('rename-after-reload.png') });
  expect(errors).toEqual([]);
});

// ご自身の書き込み用リレー（kind:10002 の write）を、インデクサーに置く（署名は、このアカウントの鍵で行う）
async function putOwnRelayList(page, indexer, me) {
  const relayList = await page.evaluate(
    async (template) => (await import('/app/passkey.js')).signWithCurrentKey(template),
    { kind: 10002, created_at: Math.floor(Date.now() / 1000), tags: [['r', `wss://${OWN}/`, 'write']], content: '' },
  );
  expect(relayList.pubkey).toBe(me.pubkey);
  indexer.store.set(`${me.pubkey}:10002`, relayList);
}

// 名前を付けて、リストを1つ作る（リスト画面の「リストを追加」から）
async function createList(page, name) {
  await page.goto('/#/lists');
  await page.getByRole('button', { name: 'リストを追加' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'リスト名' }).fill(name);
  await dialog.getByRole('button', { name: '作る', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();
}

test('リストを消す：編集の「−」から確認して送る。書き込み先に kind:5 を送り、読み直しても、消した記録がなくても出ない', async ({
  page,
  context,
}, testInfo) => {
  const own = statefulRelay();
  const { errors, yabu, indexer, own: ownRelay, me } = await start(page, context, { own });
  await putOwnRelayList(page, indexer, me);

  await createList(page, '家族');
  await createList(page, '仕事');
  const d = savedEvents(yabu, { kind: 30000, pubkey: me.pubkey }).find((e) => e.tags.some((t) => t[1] === '家族'));
  const familyId = d.tags.find((tag) => tag[0] === 'd')[1];

  // 編集にして、「家族」の「−」を押す。確認のシートが開き、まだ何も送っていない
  await page.getByRole('button', { name: '編集', exact: true }).click();
  await page.getByRole('button', { name: '家族を削除' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: 'リストを削除しますか' })).toBeVisible();
  await expect(sheet).toContainText('「家族」を削除します。');
  await page.waitForTimeout(900); // シートの開く動きが終わってから撮る
  await page.screenshot({ path: testInfo.outputPath('delete-sheet.png') });
  expect(savedEvents(yabu, { kind: 5, pubkey: me.pubkey })).toEqual([]);

  await sheet.getByRole('button', { name: 'リストを削除', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '家族を削除' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '仕事を削除' })).toBeVisible();

  // 送った先：ご自身の書き込み用リレーと yabu.me に、同じ kind:5 が1件ずつ。インデクサーには届かない
  await expect.poll(() => savedEvents(yabu, { kind: 5, pubkey: me.pubkey }).length).toBe(1);
  await expect.poll(() => savedEvents(ownRelay, { kind: 5, pubkey: me.pubkey }).length).toBe(1);
  const [deletion] = savedEvents(yabu, { kind: 5, pubkey: me.pubkey });
  expect(deletion.tags).toEqual([
    ['a', `30000:${me.pubkey}:${familyId}`],
    ['k', '30000'],
  ]);
  expect(ownRelay.published.filter((e) => e.kind === 5)).toHaveLength(1);
  expect(indexer.published).toEqual([]);

  // 読み直しても出ない（「仕事」が出ることで、一覧が読めたことを確かめてから）
  await page.reload();
  await expect(page.getByRole('link', { name: /仕事/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /家族/ })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('delete-after-reload.png') });

  // この端末の記録を消しても、消す依頼（kind:5）から出ない（ほかの端末で開いた見立て）
  await page.evaluate((pk) => localStorage.removeItem(`contacts.lists.${pk}`), me.pubkey);
  await page.reload();
  await expect(page.getByRole('link', { name: /仕事/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /家族/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('リストの並べ替え：つまみを動かすと順番が変わり、読み直しても残る（この端末だけ。リレーには送らない）。矢印キーでも動かせる', async ({
  page,
  context,
}, testInfo) => {
  const { errors, yabu, me } = await start(page, context);
  for (const name of ['Alpha', 'Bravo', 'Charlie']) await createList(page, name);
  const titles = () => page.locator('[data-list-row] .cell__title').allTextContents();

  await page.goto('/#/lists');
  await expect(page.getByRole('link', { name: /Charlie/ })).toBeVisible();
  await page.getByRole('button', { name: '編集', exact: true }).click();
  await expect.poll(titles).toEqual(['Alpha', 'Bravo', 'Charlie']);
  const sentBefore = yabu.published.length;

  // Alpha のつまみを、Bravo の下まで動かす（指で動かす操作と同じ、押したまま動かして離す）
  const first = await page.locator('[data-list-row]').nth(0).boundingBox();
  const second = await page.locator('[data-list-row]').nth(1).boundingBox();
  const handle = await page.getByRole('button', { name: 'Alphaを並べ替え' }).boundingBox();
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + (second.y - first.y) * 1.1, { steps: 8 });
  await page.mouse.up();
  await expect.poll(titles).toEqual(['Bravo', 'Alpha', 'Charlie']);
  await page.screenshot({ path: testInfo.outputPath('reorder-edit-mode.png') });

  // 矢印キーで、Charlie を一つ上へ。フォーカスは、同じつまみに残る
  await page.getByRole('button', { name: 'Charlieを並べ替え' }).focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(titles).toEqual(['Bravo', 'Charlie', 'Alpha']);
  await expect(page.getByRole('button', { name: 'Charlieを並べ替え' })).toBeFocused();

  // 順番は、この端末に保存する。リレーへの EVENT は増えていない
  expect(yabu.published.length).toBe(sentBefore);

  // 読み直しても、同じ順番のまま
  await page.reload();
  await expect(page.getByRole('link', { name: /Alpha/ })).toBeVisible();
  await page.getByRole('button', { name: '編集', exact: true }).click();
  await expect.poll(titles).toEqual(['Bravo', 'Charlie', 'Alpha']);
  expect(errors).toEqual([]);
});

test('マイカードを編集：変えた項目だけを送る。写真と確認済みアドレスは残り、読み直しても残る。マイカードが無い人には「編集」を出さない', async ({
  page,
  context,
}, testInfo) => {
  const yabu = statefulRelay();
  const { errors, me } = await start(page, context, { yabu });

  // 写真は、この端末の外（img.example.test）から読ませず、代わりの1x1の画像を返す（読めないと、コンソールに出るため）
  await page.route('https://img.example.test/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
    }),
  );

  // マイカードがまだ無い：「編集」は出さない（作る操作は、今は入れていない）
  await page.goto('/#/me');
  await expect(page.getByRole('link', { name: '鍵とセキュリティ' })).toBeVisible();
  await expect(page.getByRole('button', { name: '編集', exact: true })).toHaveCount(0);

  // マイカード（kind:0）を置く。写真・確認済みアドレス・ほかの独自の項目も入れておく
  const card = await page.evaluate(
    async (template) => (await import('/app/passkey.js')).signWithCurrentKey(template),
    {
      kind: 0,
      created_at: Math.floor(Date.now() / 1000) - 60,
      tags: [],
      content: JSON.stringify({
        name: '太郎',
        about: 'はじめまして',
        website: 'https://taro.example.test/',
        lud16: 'taro@ln.example.test',
        picture: 'https://img.example.test/p.png',
        nip05: 'taro@example.test',
        custom: { keep: [1, 2] },
      }),
    },
  );
  yabu.store.set(`${me.pubkey}:0`, card);
  await page.reload();
  await expect(page.getByRole('heading', { name: '太郎' })).toBeVisible();

  // 編集を開くと、今の値が入っている
  await page.getByRole('button', { name: '編集', exact: true }).click();
  await expect(page).toHaveURL(/#\/me\/edit$/);
  const sheet = page.getByRole('main');
  await expect(page.getByRole('heading', { name: 'マイカードを編集' })).toBeVisible();
  await expect(sheet.getByRole('textbox', { name: '名前' })).toHaveValue('太郎');
  await expect(sheet.getByRole('textbox', { name: '自己紹介' })).toHaveValue('はじめまして');
  await expect(sheet.getByRole('textbox', { name: 'ウェブサイト' })).toHaveValue('https://taro.example.test/');
  await expect(sheet.getByRole('textbox', { name: 'ライトニングアドレス' })).toHaveValue('taro@ln.example.test');

  // 形の違うライトニングアドレスは、送らずに伝える
  await sheet.getByRole('textbox', { name: 'ライトニングアドレス' }).fill('taro');
  await sheet.getByRole('button', { name: '保存', exact: true }).click();
  await expect(sheet).toContainText('入れた内容に、形の違う項目があります');
  expect(savedEvents(yabu, { kind: 0, pubkey: me.pubkey })).toHaveLength(1);
  expect(yabu.published.filter((e) => e.kind === 0)).toHaveLength(0);

  // 名前を変え、ウェブサイトを空にして保存する
  await sheet.getByRole('textbox', { name: 'ライトニングアドレス' }).fill('taro@ln.example.test');
  await sheet.getByRole('textbox', { name: '名前' }).fill('太郎二世');
  await sheet.getByRole('textbox', { name: 'ウェブサイト' }).fill('');
  await page.waitForTimeout(900);
  await page.screenshot({ path: testInfo.outputPath('profile-page.png') });
  await sheet.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveURL(/#\/me$/);
  await expect(page.getByRole('heading', { name: '太郎二世' })).toBeVisible();

  // 送った内容：変えた項目だけが変わり、写真・確認済みアドレス・独自の項目は残る
  await expect
    .poll(() => JSON.parse(savedEvents(yabu, { kind: 0, pubkey: me.pubkey })[0].content).name)
    .toBe('太郎二世');
  const saved = savedEvents(yabu, { kind: 0, pubkey: me.pubkey })[0];
  expect(JSON.parse(saved.content)).toEqual({
    name: '太郎二世',
    about: 'はじめまして',
    lud16: 'taro@ln.example.test',
    picture: 'https://img.example.test/p.png',
    nip05: 'taro@example.test',
    custom: { keep: [1, 2] },
  });
  expect(saved.created_at).toBeGreaterThan(card.created_at);

  // 読み直しても残る
  await page.reload();
  await expect(page.getByRole('heading', { name: '太郎二世' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('profile-after-save.png') });
  expect(errors).toEqual([]);
});
