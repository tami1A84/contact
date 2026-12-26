import { expect, test } from '@playwright/test';
import { npubFromHex } from '../../app/bech32.js';

const hex = (ch) => ch.repeat(64);
const ME = {
  pubkey: hex('1'),
  display_name: 'なまえ',
  nip05: 'me@example.com',
  lud16: 'me@example.com',
  about: '自分の自己紹介です。',
};
const ALICE = {
  pubkey: hex('a'),
  display_name: 'Alice Example',
  name: 'alice',
  nip05: 'alice@example.com',
  lud16: 'alice@getalby.com',
  website: 'https://example.com/alice',
  about: 'Nostrで静かに暮らしています。\n週末は写真を撮ります。',
  picture: 'https://example.invalid/alice.png',
};
const KOSHIAN = { pubkey: hex('b'), name: 'こしあん' };
const ANKLE = { pubkey: hex('c'), display_name: 'ankle' };
const XSS_NAME = '<img src=x onerror=window.__pwned=1>';
const XSS = { pubkey: hex('d'), display_name: XSS_NAME };
const CONTACTS = [ALICE, KOSHIAN, ANKLE, XSS];
const LISTS = [
  { d: 'devs', title: '開発者', isPrivate: false, pubkeys: [hex('a'), hex('c')] },
  { d: 'family', title: '家族', isPrivate: true, pubkeys: [] },
];
// メッセージとノートは、いったん出さない（オーナーの決定、2026-12-21）。戻すときは ['メッセージ', 'Zap', '共有', 'ノート'] と ['メッセージ', 'ノート']
const ACTION_LABELS = ['Zap', '共有'];
const LINK_ACTION_LABELS = [];
const HIDDEN_ACTION_LABELS = ['メッセージ', 'ノート'];

function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function seed(page, state) {
  await page.evaluate(async (next) => {
    const { setState } = await import('/app/store.js');
    setState(next);
  }, state);
}

async function open(page, hash, state = { me: ME, contacts: CONTACTS, lists: LISTS }) {
  await page.goto('/');
  await seed(page, state);
  await page.goto(`/${hash}`);
}

test.beforeEach(async ({ page }) => {
  // 写真のURLは外に出さず、画像ファイルで応答する
  await page.route('https://example.invalid/**', (route) =>
    route.fulfill({ path: 'icons/icon-512.png', contentType: 'image/png' }),
  );
});

test('初回は、アイコンと名前、「パスキーで始める」「既存のキーではじめる」の2つだけを出す（4つのアプリで共通）', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '連絡先', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'パスキーで始める' })).toBeVisible();
  await expect(page.getByRole('button', { name: '既存のキーではじめる' })).toBeVisible();
  await expect(page.locator('.welcome button')).toHaveCount(2);
  await expect(page.locator('.welcome__icon')).toBeVisible();
  expect(errors).toEqual([]);
});

test('「既存のキーではじめる」のシート：パスキーでサインイン、バックアップのファイルで入る、秘密鍵を取り込む', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '既存のキーではじめる' }).click();
  const dialog = page.getByRole('dialog', { name: '既存のキーではじめる' });
  for (const name of ['パスキーでサインイン', 'バックアップのファイルで入る', '秘密鍵を取り込む', 'やめる']) {
    await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible();
  }
});

test('初回の文字は本文と同じ色（朱の文字にしない）', async ({ page }) => {
  await page.goto('/');
  const bodyColor = await page.evaluate(() => getComputedStyle(document.body).color);
  for (const name of ['パスキーで始める', '既存のキーではじめる']) {
    const color = await page.getByRole('button', { name, exact: true }).evaluate((node) => getComputedStyle(node).color);
    expect(color, name).toBe(bodyColor);
  }
});

test('リスト画面：すべての連絡先の件数と公開リスト。「自分だけ」は表示しない（オーナーの指示）', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page, '#/lists');
  await expect(page.getByRole('heading', { name: 'リスト' })).toBeVisible();
  await expect(page.locator('a.cell', { hasText: 'すべての連絡先' }).locator('.cell__value')).toHaveText('4');
  await expect(page.getByText('公開リスト')).toBeVisible();
  await expect(page.getByText('自分だけ')).toHaveCount(0);
  await expect(page.getByText('開発者')).toBeVisible();
  await expect(page.getByText('家族')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('連絡先の一覧：マイカードが先頭、残りは名前の順', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page, '#/contacts');
  await expect(page.locator('.row--mycard .row__title')).toHaveText('なまえ');
  const names = await page.locator('section > .row .row__title').allTextContents();
  const expected = names.slice().sort(new Intl.Collator('ja', { sensitivity: 'base', numeric: true }).compare);
  expect(names).toEqual(expected);
  expect(names).toHaveLength(4);
  expect(errors).toEqual([]);
});

test('他人の名前は文字として出し、HTMLとして解釈しない', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page, '#/contacts');
  await expect(page.getByText(XSS_NAME)).toBeVisible();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  expect(errors).toEqual([]);
});

test('検索は手元の連絡先を絞り込み、マイカードは隠す', async ({ page }) => {
  await open(page, '#/contacts');
  const search = page.getByRole('searchbox', { name: '連絡先を検索' });
  await search.fill('ankle');
  await expect(page.locator('section > .row')).toHaveCount(1);
  await expect(page.locator('.row--mycard')).toHaveCount(0);
  await search.fill('zzz-no-match');
  await expect(page.getByText('一致する連絡先はありません')).toBeVisible();
});

test('連絡先カード：アクションは2つ（Zap と共有）、色はそろえる（Zapだけ黄色にしない）', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page, `#/p/${npubFromHex(ALICE.pubkey)}`);
  await expect(page.getByRole('heading', { name: 'Alice Example' })).toBeVisible();
  const styles = [];
  for (const label of ACTION_LABELS) {
    // メッセージとノートはほかのアプリへのリンク（ノートのアイコンは画像）。ほかは押すボタン（アイコンは線の SVG）
    const control = page.getByRole(LINK_ACTION_LABELS.includes(label) ? 'link' : 'button', { name: label, exact: true });
    const style = await control.evaluate((node) => {
      const computed = getComputedStyle(node);
      const svg = node.querySelector('svg');
      const box = node.getBoundingClientRect();
      return { label: node.getAttribute('aria-label'), size: [box.width, box.height], color: computed.color, background: computed.backgroundColor, stroke: svg ? getComputedStyle(svg).stroke : undefined };
    });
    styles.push(style);
  }
  expect(styles).toHaveLength(ACTION_LABELS.length);
  for (const label of HIDDEN_ACTION_LABELS) {
    await expect(page.getByRole('link', { name: label, exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(0);
  }
  for (const style of styles) {
    expect(style.color).toBe(styles[0].color);
    expect(style.size).toEqual([60, 60]);
    // Zap は、アイコンの丸だけを出す（ガラスの円に入れない。オーナーの依頼、2026-12-26）
    if (style.label === 'Zap') expect(style.background).toBe('rgba(0, 0, 0, 0)');
    else expect(style.background).not.toBe('rgba(0, 0, 0, 0)');
    if (style.stroke !== undefined) expect(style.stroke).toBe(styles[0].stroke);
  }
  // Zap のアイコンはビットコイン（オーナーの指示、2026-12-20 20:01 JST）。色は上の比較で、ほかのアイコンと同じ
  expect(await page.getByRole('button', { name: 'Zap', exact: true }).locator('use').getAttribute('href')).toBe('#i-bitcoin');
  // 連絡先カードのボタンは文字のラベルを出さない（オーナーの答え、2026-12-20）。名前は aria-label で持つ（上の getByRole）
  expect(await page.locator('.action__label').count()).toBe(0);
  expect(styles[0].color).not.toMatch(/242, 181, 68|183, 121, 31/);
  expect(errors).toEqual([]);
});

// 共有はコピーする（share.spec.mjs で確かめる）。メッセージとノートはほかのアプリへのリンク（下のテスト）。
// ここでは、ライトニングアドレスのない人の Zap が押せないことだけを確かめる
const VISUAL_ONLY_ACTION_LABELS = ['Zap'];
test('ライトニングアドレスのない人の Zap は、押しても画面も移動も開かない', async ({ page }) => {
  await open(page, `#/p/${npubFromHex(ALICE.pubkey)}`);
  let popups = 0;
  page.on('popup', () => (popups += 1));
  const before = page.url();
  for (const label of VISUAL_ONLY_ACTION_LABELS) {
    await page.getByRole('button', { name: label, exact: true }).click();
  }
  await expect(page).toHaveURL(before);
  expect(popups).toBe(0);
});

// メッセージとノートのボタンを戻すときは、下のテストのコメントも外す（オーナーの決定、2026-12-21）
/*
// メッセージは、メッセージ（www.nmessage.xyz）のその人との会話を npub で開く（issue #20）。実際のメッセージには行かず、代わりのページで開く先を確かめる
test('連絡先カード：メッセージは、メッセージのその人との会話を開く（npub で）', async ({ page }) => {
  const errors = trackErrors(page);
  // ほかのアプリは別のタブで開く（連絡先は残す）。新しいタブにも代わりのページを出す
  await page.context().route('https://www.nmessage.xyz/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>メッセージ</title><p>代わりのページ</p>' }),
  );
  await open(page, `#/p/${npubFromHex(ALICE.pubkey)}`);
  const target = `https://www.nmessage.xyz/#/c/${npubFromHex(ALICE.pubkey)}`;
  const message = page.getByRole('link', { name: 'メッセージ', exact: true });
  await expect(message).toHaveAttribute('href', target);
  await expect(message).toHaveAttribute('target', '_blank');
  const before = page.url();
  const [opened] = await Promise.all([page.waitForEvent('popup'), message.click()]);
  await expect(opened).toHaveURL(target);
  await expect(page).toHaveURL(before);
  expect(errors).toEqual([]);
});

// ノートは Post（www.npost.xyz）のその人のページを開く（issue #23）。実際の Post には行かず、代わりのページで開く先を確かめる
test('連絡先カード：ノートは Post でその人へのメンションの新規ポストを開く（公開鍵の16進で）。アイコンは Post のもの', async ({ page }) => {
  const errors = trackErrors(page);
  // ほかのアプリは別のタブで開く（連絡先は残す）。新しいタブにも代わりのページを出す
  await page.context().route('https://www.npost.xyz/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>Post</title><p>代わりのページ</p>' }),
  );
  await open(page, `#/p/${npubFromHex(ALICE.pubkey)}`);
  const target = `https://www.npost.xyz/#/person/${ALICE.pubkey}/compose`;
  const note = page.getByRole('link', { name: 'ノート', exact: true });
  await expect(note).toHaveAttribute('href', target);
  expect(await note.locator('img.action__image').evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(note).toHaveAttribute('target', '_blank');
  const before = page.url();
  const [opened] = await Promise.all([page.waitForEvent('popup'), note.click()]);
  await expect(opened).toHaveURL(target);
  await expect(page).toHaveURL(before);
  expect(errors).toEqual([]);
});

for (const scheme of ['light', 'dark']) {
  test(`連絡先カードのノート（Post のアイコン）：${scheme}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, `#/p/${npubFromHex(ALICE.pubkey)}`);
    await expect(page.getByRole('link', { name: 'ノート', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`contact-note-post-${scheme}.png`) });
  });
}
*/

test('連絡先カード：本文・リスト・ウェブサイトを出し、https 以外はリンクにしない', async ({ page }) => {
  await open(page, `#/p/${npubFromHex(ALICE.pubkey)}`, {
    me: ME,
    contacts: [{ ...ALICE, website: 'javascript:alert(1)' }],
    lists: [LISTS[0]],
  });
  await expect(page.getByText('Nostrで静かに暮らしています。')).toBeVisible();
  await expect(page.getByText('開発者', { exact: true })).toBeVisible();
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
});

test('Zapは、lud16がないとき押せない見た目にする（機能は付けない）', async ({ page }) => {
  await open(page, `#/p/${npubFromHex(ANKLE.pubkey)}`, { me: ME, contacts: [ANKLE], lists: [] });
  const zap = page.getByRole('button', { name: 'Zap', exact: true });
  await expect(zap).toHaveAttribute('aria-disabled', 'true');
  expect(await zap.evaluate((node) => getComputedStyle(node).opacity)).toBe('0.4');
  await page.goto(`/#/p/${npubFromHex(ALICE.pubkey)}`);
  await seed(page, { me: ME, contacts: [ALICE], lists: [] });
  await expect(zap).toHaveAttribute('aria-disabled', 'false');
  expect(await zap.evaluate((node) => getComputedStyle(node).opacity)).toBe('1');
  await expect(page.locator('[aria-disabled="true"]')).toHaveCount(0);
});

test('自分のカード：共有とQRコードだけを出す。文字のラベルは出さない', async ({ page }) => {
  await open(page, '#/me');
  await expect(page.getByRole('button', { name: '共有', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'QRコード', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'メッセージ', exact: true })).toHaveCount(0);
  // マイカードも、連絡先カードと同じくボタンの下に文字を出さない（オーナーの指示、2026-12-20）。名前は aria-label で持つ（上の getByRole）
  await expect(page.locator('.action__label')).toHaveCount(0);
});

test('見つからない連絡先は、その旨を伝える', async ({ page }) => {
  await open(page, `#/p/${npubFromHex(hex('e'))}`);
  await expect(page.getByText('この連絡先は見つかりません')).toBeVisible();
});

test('ビューポートは拡大を禁止しない（viewport-fit=cover のみ）', async ({ page }) => {
  await page.goto('/');
  const content = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(content).toContain('viewport-fit=cover');
  expect(content).not.toMatch(/user-scalable=no|maximum-scale/);
});

test('どの画面も横にはみ出さない', async ({ page }) => {
  const routes = ['#/lists', '#/contacts', `#/p/${npubFromHex(ALICE.pubkey)}`, '#/me'];
  for (const hash of routes) {
    await open(page, hash);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, hash).toBeLessThanOrEqual(0);
  }
});

test('アバターは、画面遷移の名前を付ける（動きを減らす設定では付けない）', async ({ page }) => {
  await open(page, '#/contacts');
  const name = await page.locator('section > .row').first().locator('.avatar').evaluate((node) => node.style.viewTransitionName);
  expect(name).toMatch(/^avatar-[0-9a-f]{8}$/);
});

test.describe('動きを減らす設定', () => {
  test.use({ reducedMotion: 'reduce' });
  test('アバターに画面遷移の名前を付けない', async ({ page }) => {
    await open(page, '#/contacts');
    const name = await page.locator('section > .row').first().locator('.avatar').evaluate((node) => node.style.viewTransitionName);
    expect(name).toBe('');
  });
});

test('ブラウザのタブで開いたときは、一覧の最下部に一度だけ案内する', async ({ page }) => {
  await open(page, '#/contacts');
  const notice = page.locator('aside.notice');
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: '閉じる' }).click();
  await expect(notice).toHaveCount(0);
  // 状態はまだ保存していないので、再読み込みのあとに入れ直す
  await page.reload();
  await seed(page, { me: ME, contacts: CONTACTS, lists: LISTS });
  await expect(page.locator('section > .row').first()).toBeVisible();
  await expect(page.locator('aside.notice')).toHaveCount(0);
});

test('自己紹介の中のhttpsのURLだけリンクになる', async ({ page }) => {
  const about = 'サイトは https://example.com/profile です。javascript:alert(1)';
  await open(page, `#/p/${npubFromHex(ALICE.pubkey)}`, {
    me: ME,
    contacts: [{ ...ALICE, about }],
    lists: [],
  });
  await expect(page.locator('a[href="https://example.com/profile"]')).toHaveCount(1);
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(page.getByText('javascript:alert(1)')).toBeVisible();
});

// リレー一覧の署名（テスト用の鍵で作ったもの）。ブラウザに入れた vendor の検証が、Node と同じ結果になるかを見る
const RELAY_LIST_EVENT = {"id":"5ad215e880f2ffea38427b852ccd3799511522a38e004927b764566ea82671d8","pubkey":"4f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa","created_at":1700000000,"kind":10002,"tags":[["r","wss://a.example.com","read"]],"content":"","sig":"abaac94157f1ff56f8dbea190436cff9407a7d5ee08d91709b651bda4bb5ee8ce74f33c3bc3f2ba1a99da06bd3c8a62b0537f417f54bbc39ed899763ee9f3d58"};

test('リレー一覧の署名は、ブラウザでも同じように確かめられる', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async (event) => {
    const { isValidRelayListEvent, latestRelayList } = await import('/app/relay-list.js');
    return {
      valid: isValidRelayListEvent(event, event.pubkey),
      tampered: isValidRelayListEvent({ ...event, content: 'x' }, event.pubkey),
      list: latestRelayList([event], event.pubkey),
    };
  }, RELAY_LIST_EVENT);
  expect(result).toEqual({
    valid: true,
    tampered: false,
    list: { createdAt: 1700000000, read: ['wss://a.example.com/'], write: [] },
  });
});

// 戻るボタンと、左端からのスワイプ（ブラウザの履歴を戻る）は、同じ履歴を使う
test.describe('戻る（ボタンと左端からのスワイプ）は、同じ履歴を戻る', () => {
  // 画面の切り替え（View Transitions）を始めた回数を数える。ブラウザの戻る（左スワイプ）では増えない
  const countTransitions = (page) =>
    page.evaluate(() => {
      window.__transitions = 0;
      const original = document.startViewTransition.bind(document);
      document.startViewTransition = (update) => {
        window.__transitions += 1;
        return original(update);
      };
    });
  const transitions = (page) => page.evaluate(() => window.__transitions);

  test('マイカードの戻るは連絡先の一覧へ戻り、履歴を増やさない。そのあとの左スワイプは一つ前（リスト）へ戻る', async ({ page }) => {
    await open(page, '#/lists');
    await page.locator('a.cell', { hasText: 'すべての連絡先' }).click();
    await expect(page).toHaveURL(/#\/contacts$/);
    await page.locator('.row--mycard').click();
    await expect(page).toHaveURL(/#\/me$/);

    await countTransitions(page);
    const before = await page.evaluate(() => history.length);
    await page.getByRole('link', { name: '戻る', exact: true }).click();
    await expect(page).toHaveURL(/#\/contacts$/);
    await expect(page.getByRole('heading', { name: '連絡先', level: 1 })).toBeVisible();
    expect(await page.evaluate(() => history.length)).toBe(before);
    expect(await transitions(page)).toBe(1);

    await page.goBack();
    await expect(page).toHaveURL(/#\/lists$/);
    expect(await transitions(page)).toBe(1);
  });

  test('左スワイプ（ブラウザの戻る）は、戻った先の画面をその場で出し、切り替えの動きを重ねない', async ({ page }) => {
    await open(page, '#/lists');
    await page.locator('a.cell', { hasText: 'すべての連絡先' }).click();
    await page.locator('.row--mycard').click();
    await expect(page).toHaveURL(/#\/me$/);
    await countTransitions(page);
    // 戻る操作の通知は、アプリの処理のあとに受ける。そのときには、もう戻った先の画面になっている
    await page.evaluate(() => {
      window.__headingOnBack = null;
      window.addEventListener('hashchange', () => {
        window.__headingOnBack = document.querySelector('h1')?.textContent ?? null;
      });
    });
    await page.goBack();
    await expect(page).toHaveURL(/#\/contacts$/);
    await expect(page.getByRole('heading', { name: '連絡先', level: 1 })).toBeVisible();
    expect(await page.evaluate(() => window.__headingOnBack)).toBe('連絡先');
    expect(await transitions(page)).toBe(0);
  });

  test('鍵とセキュリティの戻るは、マイカードへ戻り、履歴を増やさない', async ({ page }) => {
    await open(page, '#/me');
    await page.getByRole('link', { name: '鍵とセキュリティ' }).click();
    await expect(page).toHaveURL(/#\/me\/keys$/);
    const before = await page.evaluate(() => history.length);
    await page.getByRole('link', { name: 'マイカード', exact: true }).click();
    await expect(page).toHaveURL(/#\/me$/);
    expect(await page.evaluate(() => history.length)).toBe(before);
  });

  test('直接開いたマイカードで戻ると、連絡先の一覧へ置き換える（履歴は増えない）', async ({ page }) => {
    await open(page, '#/me');
    const before = await page.evaluate(() => history.length);
    await page.getByRole('link', { name: '戻る', exact: true }).click();
    await expect(page).toHaveURL(/#\/contacts$/);
    expect(await page.evaluate(() => history.length)).toBe(before);
  });

  test('戻るを続けて押しても、一つだけ戻る', async ({ page }) => {
    await open(page, '#/lists');
    await page.locator('a.cell', { hasText: 'すべての連絡先' }).click();
    await page.locator('.row--mycard').click();
    await expect(page).toHaveURL(/#\/me$/);
    await page.evaluate(() => {
      const back = document.querySelector('a[aria-label="戻る"]');
      back.click();
      back.click();
    });
    await expect(page).toHaveURL(/#\/contacts$/);
    await page.goBack();
    await expect(page).toHaveURL(/#\/lists$/);
  });

  test('連絡先の一覧の戻るのあとで左スワイプしても、連絡先の一覧へ戻らない', async ({ page }) => {
    await open(page, '#/lists');
    await page.locator('a.cell', { hasText: 'すべての連絡先' }).click();
    await expect(page).toHaveURL(/#\/contacts$/);
    await countTransitions(page);
    await page.getByRole('link', { name: 'リスト', exact: true }).click();
    await expect(page).toHaveURL(/#\/lists$/);
    expect(await transitions(page)).toBe(1);
    await page.goBack();
    await expect(page).not.toHaveURL(/#\/contacts$/);
    expect(await transitions(page)).toBe(1);
  });

  test('リストから開いた人の戻るは、そのリストへ戻る', async ({ page }) => {
    await open(page, '#/lists');
    await page.locator('a.cell', { hasText: '開発者' }).click();
    await expect(page).toHaveURL(/#\/lists\/devs$/);
    await page.locator('a.row', { hasText: 'Alice Example' }).click();
    await expect(page).toHaveURL(/#\/p\//);
    await page.getByRole('link', { name: '戻る', exact: true }).click();
    await expect(page).toHaveURL(/#\/lists\/devs$/);
    await expect(page.getByRole('heading', { name: '開発者', level: 1 })).toBeVisible();
  });
});
