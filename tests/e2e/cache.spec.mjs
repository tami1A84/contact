// 端末に保存した連絡先（ローカルファースト）：保存していたものを、リレーの返事より先に出す。
// 読み直した新しい返事で置き換える。ログアウトすると、その鍵の保存は消す。
// リレーは Playwright の routeWebSocket で立てる（署名済みのイベントを返す）。送ってよいのは REQ と CLOSE だけ。
import { expect, test } from '@playwright/test';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x33);
const FRIEND = keyFromSeed(0x44); // 連絡先
const MEMBER = keyFromSeed(0x55); // リストの中にいるが、連絡先ではない人
const LOADING = 'リレーから読んでいます…';
const FAILED = 'リレーから読めませんでした。少し待ってから、開き直してください。';
const INDEXER = 'directory.yabu.me';
const READ = 'read.example.test';

const RELAY_LIST = signed(OWNER.sk, { kind: 10002, tags: [['r', `wss://${READ}`]] });
const OWNER_EVENTS = [
  signed(OWNER.sk, { kind: 0, content: JSON.stringify({ name: 'オーナー' }) }),
  signed(OWNER.sk, { kind: 3, created_at: 1700000000, tags: [['p', FRIEND.pubkey]] }),
  signed(OWNER.sk, { kind: 30000, tags: [['d', 'devs'], ['title', '開発者'], ['p', FRIEND.pubkey], ['p', MEMBER.pubkey]] }),
];
const PEOPLE_EVENTS = [
  signed(FRIEND.sk, { kind: 0, content: JSON.stringify({ display_name: 'Alice Example' }) }),
  signed(MEMBER.sk, { kind: 0, content: JSON.stringify({ display_name: 'リストだけの人' }) }),
];
// あとから書き換えた連絡先（新しい時刻）：連絡先に入るのは MEMBER だけ
const NEWER_CONTACTS = signed(OWNER.sk, { kind: 3, created_at: 1700000100, tags: [['p', MEMBER.pubkey]] });

function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

// 前に使った鍵が残っている端末（SDK が保存する形）。開くと、確認なしで一覧に入る
async function rememberAccount(page, pubkey) {
  await page.addInitScript((key) => {
    localStorage.setItem(
      'nosskey_keyinfo',
      JSON.stringify({ credentialId: '00'.repeat(16), pubkey: key, salt: '6e6f7374722d70776b' }),
    );
  }, pubkey);
}

function matches(filter, event) {
  return (!filter.kinds || filter.kinds.includes(event.kind)) && (!filter.authors || filter.authors.includes(event.pubkey));
}

// 送られてきた REQ に、条件に合うイベントを返して EOSE を送る。state.answering が false のあいだは、何も返さない
// （返事のないリレーの代わり。接続は開いたままになる）
function relay(state, sent) {
  return (ws) => {
    ws.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      sent.push(message[0]);
      if (message[0] !== 'REQ' || !state.answering) return;
      const [, subId, ...filters] = message;
      for (const event of state.events) {
        if (filters.some((filter) => matches(filter, event))) ws.send(JSON.stringify(['EVENT', subId, event]));
      }
      ws.send(JSON.stringify(['EOSE', subId]));
    });
  };
}

// 接続先（ホスト名）ごとに、代わりのリレーを立てる。決めていない先へは、つながない
async function stubRelays(page, relays) {
  await page.routeWebSocket(/^wss:\/\//, (ws) => ws.close());
  for (const [host, handler] of Object.entries(relays)) {
    await page.routeWebSocket((url) => url.hostname === host, handler);
  }
}

// 端末に保存されている（IndexedDB の）、この鍵の連絡先の記録。なければ null
const savedRecord = (page, pubkey) =>
  page.evaluate(
    (key) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('contacts-cache', 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('accounts')) {
            db.close();
            resolve(null);
            return;
          }
          const request = db.transaction('accounts', 'readonly').objectStore('accounts').get(key);
          request.onsuccess = () => {
            db.close();
            resolve(request.result ? JSON.parse(request.result) : null);
          };
          request.onerror = () => reject(request.error);
        };
      }),
    pubkey,
  );

test('リレーが返事をする前に、保存しておいた連絡先とリストを出す', async ({ page }, testInfo) => {
  const errors = trackErrors(page);
  const sent = [];
  const read = { answering: true, events: [...OWNER_EVENTS, ...PEOPLE_EVENTS] };
  await stubRelays(page, {
    [INDEXER]: relay({ answering: true, events: [RELAY_LIST] }, sent),
    [READ]: relay(read, sent),
  });
  await rememberAccount(page, OWNER.pubkey);
  await page.goto('/');
  // 1回目：リレーから読んで、端末に保存する（画面に出るのは、保存したあと）
  await expect(page.getByRole('link', { name: /開発者/ })).toContainText('2');
  await expect.poll(() => savedRecord(page, OWNER.pubkey)).not.toBeNull();

  // 2回目：リレーは返事をしない。保存したものは、読み終わる前から出ている
  read.answering = false;
  await page.reload();
  await expect(page.getByRole('link', { name: /開発者/ })).toContainText('2');
  await expect(page.getByRole('link', { name: /すべての連絡先/ })).toContainText('1');
  await expect(page.getByText(LOADING)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('cached-while-relay-silent.png') });

  // 返事が来ないまま時間切れになっても、保存したものは出したまま
  await expect(page.getByText(FAILED)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: /開発者/ })).toContainText('2');
  await page.screenshot({ path: testInfo.outputPath('cached-after-relay-failed.png') });

  for (const type of sent) expect(['REQ', 'CLOSE']).toContain(type);
  expect(errors).toEqual([]);
});

test('読み直した新しい返事で、保存したものを置き換える', async ({ page }) => {
  const errors = trackErrors(page);
  const read = { answering: true, events: [...OWNER_EVENTS, ...PEOPLE_EVENTS] };
  await stubRelays(page, {
    [INDEXER]: relay({ answering: true, events: [RELAY_LIST] }, []),
    [READ]: relay(read, []),
  });
  await rememberAccount(page, OWNER.pubkey);
  await page.goto('/#/contacts');
  await expect(page.getByRole('link', { name: /Alice Example/ })).toBeVisible();

  // 連絡先を書き換えたあとの読み直し：保存も、新しい内容に置き換わる
  read.events = [...OWNER_EVENTS.filter((event) => event.kind !== 3), NEWER_CONTACTS, ...PEOPLE_EVENTS];
  await page.reload();
  await expect(page.getByRole('link', { name: /リストだけの人/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Alice Example/ })).toHaveCount(0);

  await expect
    .poll(async () => {
      const record = await savedRecord(page, OWNER.pubkey);
      return record?.own.filter((event) => event.kind === 3).map((event) => event.created_at);
    })
    .toEqual([NEWER_CONTACTS.created_at]);
  expect(errors).toEqual([]);
});

test('ログアウトすると、保存しておいた連絡先も消す', async ({ page }) => {
  const errors = trackErrors(page);
  await stubRelays(page, {
    [INDEXER]: relay({ answering: true, events: [RELAY_LIST] }, []),
    [READ]: relay({ answering: true, events: [...OWNER_EVENTS, ...PEOPLE_EVENTS] }, []),
  });
  await rememberAccount(page, OWNER.pubkey);
  await page.goto('/');
  await expect(page.getByRole('link', { name: /開発者/ })).toContainText('2');
  await expect.poll(() => savedRecord(page, OWNER.pubkey)).not.toBeNull();

  await page.goto('/#/me');
  await page.getByRole('link', { name: '鍵とセキュリティ' }).click();
  await page.getByRole('button', { name: 'この端末からログアウト' }).click();
  await expect(page.getByRole('button', { name: '既存のキーではじめる' })).toBeVisible();
  await expect.poll(() => savedRecord(page, OWNER.pubkey)).toBeNull();
  expect(errors).toEqual([]);
});
