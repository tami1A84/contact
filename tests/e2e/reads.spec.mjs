// 読み込み：自分の連絡先・リストを、リレーから読んで出す（読むだけ）。
// リレーの代わりは Playwright の routeWebSocket で立て、署名済みのイベントを返す。
// 送ってよいのは REQ と CLOSE だけ（EVENT は送らない）。
import { expect, test } from '@playwright/test';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x33);
const FRIEND = keyFromSeed(0x44); // 連絡先
const MEMBER = keyFromSeed(0x55); // リストの中にいるが、連絡先ではない人
const PRIVATE_NOTE = 'このリストは暗号化されているため、中身はまだ表示できません';
const LOADING = 'リレーから読んでいます…';
const FAILED = 'リレーから読めませんでした。少し待ってから、開き直してください。';
const INDEXER = 'directory.yabu.me';
const READ = 'read.example.test';
const FALLBACK = 'yabu.me';

// 自分の関係リスト（kind:10002）は、読み先として READ を指す
const RELAY_LIST = signed(OWNER.sk, { kind: 10002, tags: [['r', `wss://${READ}`]] });
const OWNER_EVENTS = [
  signed(OWNER.sk, { kind: 0, content: JSON.stringify({ name: 'オーナー', display_name: '自分の名前' }) }),
  signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] }),
  signed(OWNER.sk, { kind: 30000, tags: [['d', 'devs'], ['title', '開発者'], ['p', FRIEND.pubkey], ['p', MEMBER.pubkey]] }),
  // 中身がある一覧は、暗号化された「自分だけ」のリスト
  signed(OWNER.sk, { kind: 30000, tags: [['d', 'family'], ['title', '家族']], content: 'c2VjcmV0P2l2PWFiYw==' }),
];
const PEOPLE_EVENTS = [
  signed(FRIEND.sk, { kind: 0, content: JSON.stringify({ display_name: 'Alice Example' }) }),
  signed(MEMBER.sk, { kind: 0, content: JSON.stringify({ display_name: 'リストだけの人' }) }),
];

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

// 送られてきた REQ に、条件に合うイベントを返して EOSE を送る。gate があれば、それが開くまで返さない。
// 送られた種類は sent に残す（EVENT など、読むこと以外を送っていないかを見る）
function serve(events, sent, gate = null) {
  return (ws) => {
    ws.onMessage(async (raw) => {
      const message = JSON.parse(String(raw));
      sent.push(message[0]);
      if (message[0] !== 'REQ') return;
      if (gate) await gate;
      const [, subId, ...filters] = message;
      for (const event of events) {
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

test('保存しておいたアカウントを開くと、リレーから連絡先とリストを読んで出す', async ({ page }) => {
  const errors = trackErrors(page);
  const sent = [];
  await stubRelays(page, {
    [INDEXER]: serve([RELAY_LIST], sent),
    [READ]: serve([...OWNER_EVENTS, ...PEOPLE_EVENTS], sent),
  });
  await rememberAccount(page, OWNER.pubkey);
  await page.goto('/');

  await expect(page.getByRole('link', { name: /開発者/ })).toContainText('2');
  await expect(page.getByRole('link', { name: /家族/ })).toContainText('—');
  await expect(page.getByRole('link', { name: /すべての連絡先/ })).toContainText('1');
  await page.getByRole('link', { name: /家族/ }).click();
  await expect(page.getByText(PRIVATE_NOTE)).toBeVisible();

  expect(sent).toContain('REQ');
  for (const type of sent) expect(['REQ', 'CLOSE']).toContain(type);
  expect(errors).toEqual([]);
});

test('リストの中の人は、連絡先でなくても名前で出る。カードも開け、連絡先には入らない', async ({ page }) => {
  const errors = trackErrors(page);
  await stubRelays(page, {
    [INDEXER]: serve([RELAY_LIST], []),
    [READ]: serve([...OWNER_EVENTS, ...PEOPLE_EVENTS], []),
  });
  await rememberAccount(page, OWNER.pubkey);
  await page.goto('/#/lists');

  await page.getByRole('link', { name: /開発者/ }).click();
  await expect(page.getByRole('link', { name: /Alice Example/ })).toBeVisible();
  await page.getByRole('link', { name: /リストだけの人/ }).click();
  await expect(page.getByText('この連絡先は見つかりません')).toHaveCount(0);
  await expect(page.getByText('リストだけの人').first()).toBeVisible();

  await page.goto('/#/contacts');
  await expect(page.getByRole('link', { name: /Alice Example/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /リストだけの人/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('読んでいる間は「リレーから読んでいます…」を出し、読み終わったら消す', async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await stubRelays(page, {
    [INDEXER]: serve([RELAY_LIST], []),
    [READ]: serve([...OWNER_EVENTS, ...PEOPLE_EVENTS], [], gate),
  });
  await rememberAccount(page, OWNER.pubkey);
  await page.goto('/');

  await expect(page.getByText(LOADING)).toBeVisible();
  release();
  await expect(page.getByText(LOADING)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /開発者/ })).toBeVisible();
});

test('リレーから読めなかったら、その旨を出し、一覧は空のまま', async ({ page }) => {
  const errors = trackErrors(page);
  await stubRelays(page, {
    [INDEXER]: serve([RELAY_LIST], []),
    [READ]: (ws) => ws.close(),
  });
  await rememberAccount(page, OWNER.pubkey);
  await page.goto('/');

  await expect(page.getByText(FAILED)).toBeVisible();
  await expect(page.getByRole('link', { name: /開発者/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('署名の合わない連絡先（kind:3）は使わない。ほかの読み込みは、そのまま出す', async ({ page }) => {
  // 作者は自分のままで、中身だけ書き換えたもの（id と署名が合わない）
  const tampered = { ...signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] }), tags: [['p', MEMBER.pubkey]] };
  const events = [...OWNER_EVENTS.filter((event) => event.kind !== 3), tampered, ...PEOPLE_EVENTS];
  await stubRelays(page, {
    [INDEXER]: serve([RELAY_LIST], []),
    [READ]: serve(events, []),
  });
  await rememberAccount(page, OWNER.pubkey);
  await page.goto('/');

  await expect(page.getByRole('link', { name: /すべての連絡先/ })).toHaveText(/すべての連絡先\s*0/);
  await expect(page.getByRole('link', { name: /開発者/ })).toContainText('2');
});

test('一覧の読み先が見つからないときは、yabu.me を使う（自分の読み先は使わない）', async ({ page }) => {
  const fallbackSent = [];
  const readSent = [];
  await stubRelays(page, {
    [INDEXER]: serve([], []),
    [FALLBACK]: serve([...OWNER_EVENTS, ...PEOPLE_EVENTS], fallbackSent),
    [READ]: serve([...OWNER_EVENTS, ...PEOPLE_EVENTS], readSent),
  });
  await rememberAccount(page, OWNER.pubkey);
  await page.goto('/');

  await expect(page.getByRole('link', { name: /開発者/ })).toContainText('2');
  expect(fallbackSent).toContain('REQ');
  expect(readSent).toEqual([]);
});
