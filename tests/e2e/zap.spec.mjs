// Zap（flow.zap、issue #21）：連絡先カードの ₿ から、金額とひとことを入れて送る（金額に既定の値はない）。送るたびに Face ID で確認する。
// 払い方は、NWC（マイカードの編集で登録）→ WebLN（ブラウザのウォレット）→ 請求書（コピーして外で払う）。
// 依頼（kind 9734）は、受け取る人の読み先（取れなければ yabu.me）を入れて署名し、窓口（LNURL-pay）に渡す。
// NWC の払いの依頼は、ウォレットのリレーにだけ届く。ご自身の書き込み先やインデクサーには出ない。
import { expect, test } from '@playwright/test';
import { npubFromHex } from '../../app/bech32.js';
import { publicKeyOf } from '../../app/local-sign.js';
import { nwcWallet } from '../support/nwc-wallet.mjs';
import { startAccount, trackErrors, useAuthenticator } from '../support/passkey-helpers.mjs';
import { statefulRelay, stubRelays } from '../support/relay-mock.mjs';
import { keyFromSeed, signed, verifyEvent } from '../support/signing.mjs';

const INDEXER = 'directory.yabu.me';
const FALLBACK = 'yabu.me';
const LN_HOST = 'alice.example.test';
const NWC_HOST = 'nwc.example.test';
const ALICE = keyFromSeed(0x61);
const BOB = keyFromSeed(0x62);
const SERVICE = keyFromSeed(0x63); // 窓口が Zap の記録に署名する鍵（nostrPubkey）
const WALLET_SECRET = '0'.repeat(62) + '51';
const WALLET_PUB = publicKeyOf(WALLET_SECRET);
const CLIENT_SECRET = 'cd'.repeat(32); // NWC の接続情報の秘密（この端末だけに残る）
const NWC_URI = `nostr+walletconnect://${WALLET_PUB}?relay=${encodeURIComponent(`wss://${NWC_HOST}/`)}&secret=${CLIENT_SECRET}`;
// 窓口は、頼まれた金額（msat）ちょうどの請求書を返す
const invoiceFor = (msat) => `lnbc${Number(msat) / 100}n1pjzapzap0000000000000000000000000000000000000000000000000`;
const PREIMAGE = 'ab'.repeat(32);
const ALICE_NPUB = npubFromHex(ALICE.pubkey);
const BOB_NPUB = npubFromHex(BOB.pubkey);

const ALICE_PROFILE = signed(ALICE.sk, {
  kind: 0,
  content: JSON.stringify({ display_name: 'Alice Example', name: 'alice', lud16: `alice@${LN_HOST}` }),
});
const BOB_PROFILE = signed(BOB.sk, { kind: 0, content: JSON.stringify({ display_name: 'Bob Example', name: 'bob' }) });

// 窓口（LNURL-pay）の代わり。依頼（nostr）と金額を記録し、請求書を返す
async function routeLightning(page, calls) {
  await page.route(`https://${LN_HOST}/**`, (route) => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*' };
    if (url.pathname === '/.well-known/lnurlp/alice') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers,
        body: JSON.stringify({
          tag: 'payRequest',
          callback: `https://${LN_HOST}/lnurlp/cb`,
          minSendable: 1000,
          maxSendable: 100000000000,
          metadata: JSON.stringify([['text/plain', 'alice']]),
          commentAllowed: 200,
          allowsNostr: true,
          nostrPubkey: SERVICE.pubkey,
        }),
      });
    }
    if (url.pathname === '/lnurlp/cb') {
      calls.push(Object.fromEntries(url.searchParams));
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ pr: invoiceFor(url.searchParams.get('amount')) }) });
    }
    return route.fulfill({ status: 404, headers, body: '{}' });
  });
}

// リレーを立ててから、パスキーでアカウントを作る。Face ID の回数は、送るたびに増えるかを見る
async function start(page, context, { wallet = null } = {}) {
  const errors = trackErrors(page);
  const yabu = statefulRelay();
  const indexer = statefulRelay();
  for (const relay of [yabu, indexer]) {
    relay.store.set(`${ALICE.pubkey}:0`, ALICE_PROFILE);
    relay.store.set(`${BOB.pubkey}:0`, BOB_PROFILE);
  }
  const relays = { [INDEXER]: indexer.handler, [FALLBACK]: yabu.handler };
  if (wallet) relays[NWC_HOST] = wallet.handler;
  await stubRelays(page, relays);
  const cdp = await useAuthenticator(context, page);
  let faceIds = 0;
  cdp.on('WebAuthn.credentialAsserted', () => {
    faceIds += 1;
  });
  const me = await startAccount(page);
  return { errors, yabu, indexer, me, faceIds: () => faceIds };
}

// 連絡先に入れる（書き込みは読み先・書き先に届く。送るのは、ご自身の書き先と yabu.me）
async function addContact(page, pubkey) {
  await page.goto('/#/contacts');
  const add = page.locator('footer.dock, section.empty').getByRole('button', { name: '連絡先に追加' }).first();
  await add.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Nostr ID または公開鍵' }).fill(pubkey);
  await dialog.getByRole('button', { name: '追加', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

// 金額（₿）の欄。既定の金額はないので、送る前に入れる
const amountOf = (sheet) => sheet.getByRole('textbox', { name: '金額（₿）', exact: true });

test('Zap：NWC で払う。依頼は署名して相手の読み先へ、払いはウォレットへ。送るたびに Face ID を求め、接続情報はこの端末の外へ出さない', async ({
  page,
  context,
}, testInfo) => {
  const wallet = nwcWallet({ walletSecret: WALLET_SECRET, preimage: PREIMAGE });
  const lightning = [];
  await routeLightning(page, lightning);
  const { errors, yabu, indexer, me, faceIds } = await start(page, context, { wallet });

  // マイカード（kind:0）を置き、編集を開けるようにする（マイカードの画面で読み直す。write.spec と同じ手順）
  await page.goto('/#/me');
  const card = await page.evaluate(
    async (template) => (await import('/app/passkey.js')).signWithCurrentKey(template),
    { kind: 0, created_at: Math.floor(Date.now() / 1000) - 60, tags: [], content: JSON.stringify({ name: '太郎' }) },
  );
  yabu.store.set(`${me.pubkey}:0`, card);
  await page.reload();
  await expect(page.getByRole('heading', { name: '太郎' })).toBeVisible();

  // マイカードの編集で、ウォレットを登録する。保存を押すと、ウォレットに問い合わせてから保存して閉じる（ボタンは「保存」ひとつ）
  await page.getByRole('button', { name: '編集', exact: true }).click();
  let sheet = page.getByRole('main');
  await sheet.getByLabel('ウォレットの接続情報').fill(NWC_URI);
  await sheet.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveURL(/#\/me$/);
  expect(await page.evaluate((key) => localStorage.getItem(key), `contacts.nwc.${me.pubkey}`)).toBe(NWC_URI);
  // 開き直すと、つながっていることが見える（ホストの名前だけ）。入れた欄は空に戻る
  await page.getByRole('button', { name: '編集', exact: true }).click();
  sheet = page.getByRole('main');
  await expect(sheet.getByText(`つながっています（リレー：${NWC_HOST}）。`)).toBeVisible();
  await expect(sheet.getByLabel('ウォレットの接続情報')).toHaveValue('');
  // 保存のボタンより上に出ている。ウォレットの欄を画面に入れてから撮る（シートの中で、下にスクロールしている）
  await sheet.getByText(`つながっています（リレー：${NWC_HOST}）。`).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('02-my-card-nwc-connected.png') });
  // 登録のときは、ウォレットに接続の確認（get_info）を1回送っただけ。払いは送らない
  expect(wallet.methods).toEqual(['get_info']);
  // 接続情報は、画面にも、リレーに送ったものにも入らない
  expect(await page.content()).not.toContain(CLIENT_SECRET);
  for (const relay of [yabu, indexer]) {
    for (const event of relay.published) expect(JSON.stringify(event)).not.toContain(CLIENT_SECRET);
  }
  await sheet.getByRole('button', { name: 'やめる', exact: true }).click();
  await expect(page).toHaveURL(/#\/me$/);

  // 相手（Alice）を連絡先に入れて、カードの Zap を押す
  await addContact(page, ALICE.pubkey);
  await page.goto(`/#/p/${ALICE_NPUB}`);
  await expect(page.getByRole('heading', { name: 'Alice Example' })).toBeVisible();
  const zap = page.getByRole('button', { name: 'Zap', exact: true });
  await expect(zap).toHaveAttribute('aria-disabled', 'false');
  await zap.click();
  sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('heading', { name: 'Alice Example に Zap' })).toBeVisible();
  // 金額の欄は空で始まる（既定の金額はない）。ボタンにない ₿250 を入れる
  await expect(amountOf(sheet)).toHaveValue('');
  await amountOf(sheet).fill('250');
  await sheet.getByRole('textbox', { name: 'ひとこと（任意）' }).fill('ありがとう');
  await sheet.screenshot({ path: testInfo.outputPath('03-zap-sheet.png') });

  const before = faceIds();
  await sheet.getByRole('button', { name: '送る', exact: true }).click();
  // 払えたら、シートは閉じる（「送りました」の画面は出さない）
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15000 });
  expect(faceIds() - before).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('04-zap-sent.png') });

  // 依頼（kind 9734）は、署名が正しく、相手・金額・読み先・ひとことが入っている
  expect(lightning).toHaveLength(1);
  expect(lightning[0].amount).toBe('250000');
  const request = JSON.parse(lightning[0].nostr);
  expect(verifyEvent(request)).toBe(true);
  expect(request).toMatchObject({ kind: 9734, pubkey: me.pubkey, content: 'ありがとう' });
  expect(request.tags).toEqual(
    expect.arrayContaining([
      ['p', ALICE.pubkey],
      ['amount', '250000'],
      ['relays', `wss://${FALLBACK}/`],
    ]),
  );

  // ウォレットのリレーに届いた依頼は、登録の確認（get_info）と払い（pay_invoice）の2件だけ。請求書は、ウォレットが開けたもの（NIP-04 で暗号化されている）
  expect(wallet.methods).toEqual(['get_info', 'pay_invoice']);
  for (const request of wallet.requests) {
    expect(request.kind).toBe(23194);
    expect(request.tags).toContainEqual(['p', WALLET_PUB]);
    expect(request.content).toContain('?iv=');
  }
  expect(wallet.paid).toEqual([invoiceFor(250_000)]);
  for (const relay of [yabu, indexer]) {
    expect(relay.published.filter((event) => event.kind === 23194)).toEqual([]);
  }

  // ログアウトすると、この端末の接続情報も消える
  await page.goto('/#/me/keys');
  await page.getByRole('button', { name: 'サインアウト' }).click();
  await expect(page.getByRole('button', { name: '既存のキーではじめる' })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), `contacts.nwc.${me.pubkey}`)).toBeNull();
  expect(errors).toEqual([]);
});

test('Zap：NIP-44 だけのウォレットでも払える。案内（kind 13194）を読んで NIP-44 で依頼し、NIP-04 の依頼は送らない', async ({
  page,
  context,
}, testInfo) => {
  // ウォレットが返事をしない場合の時間切れ（60 秒）まで待って、その画面を残す
  test.setTimeout(150_000);
  // このウォレットは NIP-44 だけで話し、案内にそう書く。NIP-04 の依頼には返事をしない（読めないので）
  const wallet = nwcWallet({ walletSecret: WALLET_SECRET, preimage: PREIMAGE, schemes: ['nip44_v2'], info: true });
  const lightning = [];
  await routeLightning(page, lightning);
  const { errors, me } = await start(page, context, { wallet });
  await page.evaluate(([key, uri]) => localStorage.setItem(key, uri), [`contacts.nwc.${me.pubkey}`, NWC_URI]);
  await addContact(page, ALICE.pubkey);
  await page.goto(`/#/p/${ALICE_NPUB}`);
  await page.getByRole('button', { name: 'Zap', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await amountOf(sheet).fill('250');
  await sheet.getByRole('button', { name: '送る', exact: true }).click();
  // 払えたら、シートは閉じる。返事がないときは知らせを出して残るので、その画面を撮ってから落ちる
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 90_000 }).catch(async (error) => {
    await sheet.screenshot({ path: testInfo.outputPath('07-zap-nip44-wallet-failed.png') });
    throw error;
  });
  await page.screenshot({ path: testInfo.outputPath('07-zap-nip44-closed.png') });
  // 依頼は NIP-44 で、encryption タグつき。払ったのは、ウォレットが開けた請求書だけ
  expect(wallet.requests).toHaveLength(1);
  expect(wallet.requests[0].tags).toContainEqual(['encryption', 'nip44_v2']);
  expect(wallet.schemesUsed).toEqual(['nip44_v2']);
  expect(wallet.paid).toEqual([invoiceFor(250_000)]);
  expect(errors).toEqual([]);
});

test('Zap：ウォレットがないときは、請求書を見せてコピーできる。払ったかどうかは、この画面では分からないと伝える', async ({
  page,
  context,
}, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const lightning = [];
  await routeLightning(page, lightning);
  const { errors, faceIds } = await start(page, context);
  await addContact(page, ALICE.pubkey);
  await page.goto(`/#/p/${ALICE_NPUB}`);
  await page.getByRole('button', { name: 'Zap', exact: true }).click();
  const sheet = page.getByRole('dialog');

  await amountOf(sheet).fill('100');
  const before = faceIds();
  await sheet.getByRole('button', { name: '送る', exact: true }).click();
  await expect(sheet.getByRole('heading', { name: 'Alice Example への請求書' })).toBeVisible();
  await expect(sheet.getByRole('textbox', { name: '請求書' })).toHaveValue(invoiceFor(100_000));
  await expect(sheet).toContainText('払っても、この画面は変わりません');
  expect(faceIds() - before).toBe(1);
  await sheet.screenshot({ path: testInfo.outputPath('05-invoice.png') });

  await sheet.getByRole('button', { name: 'コピー', exact: true }).click();
  await expect(sheet.getByRole('status')).toContainText('コピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(invoiceFor(100_000));
  expect(lightning).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('Zap：ライトニングアドレスのない人の Zap は押せず、送る画面も開かない', async ({ page, context }) => {
  const { errors } = await start(page, context);
  await addContact(page, BOB.pubkey);
  await page.goto(`/#/p/${BOB_NPUB}`);
  await expect(page.getByRole('heading', { name: 'Bob Example' })).toBeVisible();
  const zap = page.getByRole('button', { name: 'Zap', exact: true });
  await expect(zap).toHaveAttribute('aria-disabled', 'true');
  await zap.click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Zap：ブラウザのウォレット（WebLN）で払う。続けて送っても、送るたびに Face ID を求める', async ({ page, context }) => {
  await page.addInitScript(() => {
    window.__weblnPaid = [];
    window.webln = {
      enable: async () => {},
      sendPayment: async (pr) => {
        window.__weblnPaid.push(pr);
        return { preimage: 'cd'.repeat(32) };
      },
    };
  });
  const lightning = [];
  await routeLightning(page, lightning);
  const { errors, faceIds } = await start(page, context);
  await addContact(page, ALICE.pubkey);
  await page.goto(`/#/p/${ALICE_NPUB}`);

  for (const [round, sats] of [[1, 250], [2, 1200]]) {
    await page.getByRole('button', { name: 'Zap', exact: true }).click();
    const sheet = page.getByRole('dialog');
    // 開き直すと、金額は空で始まる（前の金額は引き継がない）
    await expect(amountOf(sheet)).toHaveValue('');
    await amountOf(sheet).fill(String(sats));
    const before = faceIds();
    await sheet.getByRole('button', { name: '送る', exact: true }).click();
    // 払えたら、シートは閉じる
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15000 });
    expect(faceIds() - before, `送る ${round} 回目`).toBe(1);
  }
  expect(await page.evaluate(() => window.__weblnPaid)).toEqual([invoiceFor(250_000), invoiceFor(1_200_000)]);
  expect(lightning).toHaveLength(2);
  // 入れた金額が、そのまま窓口に渡る（ボタンの金額ではない）。2 回目は前の金額を引き継がない
  expect(lightning.map((call) => call.amount)).toEqual(['250000', '1200000']);
  expect(errors).toEqual([]);
});

test('Zap：ウォレットが断ったときは、理由と次にすることを伝え、もう一度送れる', async ({ page, context }, testInfo) => {
  const wallet = nwcWallet({ walletSecret: WALLET_SECRET, preimage: PREIMAGE, error: 'INSUFFICIENT_BALANCE' });
  const lightning = [];
  await routeLightning(page, lightning);
  const { errors, me } = await start(page, context, { wallet });
  // 接続は、マイカードの編集で登録するのと同じ保存先に置く（登録の画面の確認は、上のテストで済んでいる）
  await page.evaluate(([key, uri]) => localStorage.setItem(key, uri), [`contacts.nwc.${me.pubkey}`, NWC_URI]);
  await addContact(page, ALICE.pubkey);
  await page.goto(`/#/p/${ALICE_NPUB}`);
  await page.getByRole('button', { name: 'Zap', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await amountOf(sheet).fill('100');
  await sheet.getByRole('button', { name: '送る', exact: true }).click();
  await expect(sheet.getByRole('status')).toContainText('ウォレットが支払いを断りました');
  await expect(sheet.getByRole('button', { name: '送る', exact: true })).toBeEnabled();
  await sheet.screenshot({ path: testInfo.outputPath('06-wallet-refused.png') });
  expect(wallet.paid).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('Zap：送っている間は、Escape でシートを閉じられない。払えたら、シートは閉じる', async ({ page, context }) => {
  const wallet = nwcWallet({ walletSecret: WALLET_SECRET, preimage: PREIMAGE, delayMs: 1500 });
  const lightning = [];
  await routeLightning(page, lightning);
  const { errors, me } = await start(page, context, { wallet });
  await page.evaluate(([key, uri]) => localStorage.setItem(key, uri), [`contacts.nwc.${me.pubkey}`, NWC_URI]);
  await addContact(page, ALICE.pubkey);
  await page.goto(`/#/p/${ALICE_NPUB}`);
  await page.getByRole('button', { name: 'Zap', exact: true }).click();
  const sheet = page.getByRole('dialog');
  await amountOf(sheet).fill('100');
  await sheet.getByRole('button', { name: '送る', exact: true }).click();
  await expect(sheet.getByRole('button', { name: '送信中…', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(sheet.getByRole('button', { name: '送信中…', exact: true })).toBeVisible();
  // 払えたら、シートは閉じる
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15000 });
  expect(wallet.paid).toHaveLength(1);
  expect(errors).toEqual([]);
});


test('Zap：金額は空で始まる（既定の金額はない）。送る画面に説明文は置かない。数字でない・0 以下は、Face ID も請求も出さず、文は出さずに金額の欄へ戻す。全角の数字は受ける', async ({ page, context }, testInfo) => {
  const lightning = [];
  await routeLightning(page, lightning);
  const { errors, faceIds } = await start(page, context);
  await addContact(page, ALICE.pubkey);
  await page.goto(`/#/p/${ALICE_NPUB}`);
  await page.getByRole('button', { name: 'Zap', exact: true }).click();
  const sheet = page.getByRole('dialog');
  // 金額の欄は空で、金額のボタンはない
  await expect(amountOf(sheet)).toHaveValue('');
  await expect(sheet.getByRole('button', { name: /sats|₿/ })).toHaveCount(0);
  // 金額は ₿ で書く（BIP 177）。sats とは書かない
  await expect(sheet).not.toContainText('sats');
  // 説明文は置かない（送るたびの一文も、金額の一文も出さない）
  await expect(sheet).not.toContainText('送るたびに');
  await sheet.screenshot({ path: testInfo.outputPath('08-zap-sheet-initial.png') });

  const before = faceIds();
  for (const text of ['', '0', '1.5', '-5', '12円']) {
    await amountOf(sheet).fill(text);
    await sheet.getByRole('button', { name: '送る', exact: true }).click();
    // 文は出さず、金額の欄へ戻す
    await expect(amountOf(sheet)).toBeFocused();
    await expect(sheet.getByRole('status')).toHaveCount(0);
    if (text === '') await sheet.screenshot({ path: testInfo.outputPath('09-zap-amount-empty.png') });
  }
  expect(faceIds() - before).toBe(0);
  expect(lightning).toEqual([]);

  // 全角の数字は受ける。ウォレットがないので、₿12 の請求書を見せる
  await amountOf(sheet).fill('１２');
  await sheet.getByRole('button', { name: '送る', exact: true }).click();
  await expect(sheet.getByRole('heading', { name: 'Alice Example への請求書' })).toBeVisible();
  await expect(sheet).toContainText('₿12 の請求書です');
  expect(lightning.map((call) => call.amount)).toEqual(['12000']);
  expect(errors).toEqual([]);
});

// マイカード（kind:0）を置いて、マイカードの画面で読み直す
async function putMyCard(page, yabu, me, name) {
  await page.goto('/#/me');
  const card = await page.evaluate(
    async (template) => (await import('/app/passkey.js')).signWithCurrentKey(template),
    { kind: 0, created_at: Math.floor(Date.now() / 1000) - 60, tags: [], content: JSON.stringify({ name }) },
  );
  yabu.store.set(`${me.pubkey}:0`, card);
  await page.reload();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

test('マイカードの保存：ウォレットが返事をすると、接続を保存して閉じる。マイカードの変更も一緒に送る', async ({ page, context }) => {
  const wallet = nwcWallet({ walletSecret: WALLET_SECRET, preimage: PREIMAGE });
  const { errors, yabu, me } = await start(page, context, { wallet });
  await putMyCard(page, yabu, me, '太郎');
  await page.getByRole('button', { name: '編集', exact: true }).click();
  const sheet = page.getByRole('main');
  await sheet.getByLabel('名前', { exact: true }).fill('次郎');
  await sheet.getByLabel('ウォレットの接続情報').fill(NWC_URI);
  await sheet.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveURL(/#\/me$/);
  expect(await page.evaluate((key) => localStorage.getItem(key), `contacts.nwc.${me.pubkey}`)).toBe(NWC_URI);
  const sent = yabu.published.filter((event) => event.kind === 0 && event.pubkey === me.pubkey).at(-1);
  expect(JSON.parse(sent.content).name).toBe('次郎');
  expect(wallet.methods).toEqual(['get_info']);
  expect(wallet.paid).toEqual([]);
  expect(errors).toEqual([]);
});

test('マイカードの保存：ウォレットが返事をしなければ、接続は保存せず、入れた文字を残して知らせる。マイカードの変更は残る', async ({ page, context }, testInfo) => {
  // どの暗号の依頼も読まないウォレット（返事をしない）。確かめの時間切れ（15 秒）まで待って、その画面を残す
  test.setTimeout(90_000);
  const wallet = nwcWallet({ walletSecret: WALLET_SECRET, preimage: PREIMAGE, schemes: [] });
  const { errors, yabu, me } = await start(page, context, { wallet });
  await putMyCard(page, yabu, me, '太郎');
  await page.getByRole('button', { name: '編集', exact: true }).click();
  const sheet = page.getByRole('main');
  await sheet.getByLabel('名前', { exact: true }).fill('次郎');
  await sheet.getByLabel('ウォレットの接続情報').fill(NWC_URI);
  await sheet.getByRole('button', { name: '保存', exact: true }).click();
  // 確かめている間は、保存が送信中になる
  await expect(sheet.getByRole('button', { name: '送信中…', exact: true })).toBeVisible();
  // 返事がないので、接続は保存されず、入れた文字は残る（シートは開いたまま）
  const notice = sheet.getByRole('status').filter({ hasText: 'ウォレットから返事がありませんでした' });
  await expect(notice).toBeVisible({ timeout: 60_000 });
  await expect(sheet.getByLabel('ウォレットの接続情報')).toHaveValue(NWC_URI);
  expect(await page.evaluate((key) => localStorage.getItem(key), `contacts.nwc.${me.pubkey}`)).toBeNull();
  // 知らせと、入れた文字が残っているところを、画面に入れてから撮る
  await notice.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('08-nwc-no-reply.png') });
  // マイカードの変更は残る（送った kind:0 に、新しい名前が入っている）。払いは送っていない（確かめの依頼が1件だけ）
  const sent = yabu.published.filter((event) => event.kind === 0 && event.pubkey === me.pubkey).at(-1);
  expect(JSON.parse(sent.content).name).toBe('次郎');
  expect(wallet.requests).toHaveLength(1);
  expect(wallet.paid).toEqual([]);
  expect(errors).toEqual([]);
});

test('マイカードの保存：接続情報の形が違うときは、何も送らず、入れた文字を残して直してもらう', async ({ page, context }) => {
  const wallet = nwcWallet({ walletSecret: WALLET_SECRET, preimage: PREIMAGE });
  const { errors, yabu, me } = await start(page, context, { wallet });
  await putMyCard(page, yabu, me, '太郎');
  await page.getByRole('button', { name: '編集', exact: true }).click();
  const sheet = page.getByRole('main');
  await sheet.getByLabel('名前', { exact: true }).fill('次郎');
  await sheet.getByLabel('ウォレットの接続情報').fill('https://example.com/not-a-wallet');
  await sheet.getByRole('button', { name: '保存', exact: true }).click();
  await expect(sheet.getByRole('status').filter({ hasText: '接続情報の形が違います' })).toBeVisible();
  await expect(sheet.getByLabel('ウォレットの接続情報')).toHaveValue('https://example.com/not-a-wallet');
  await expect(sheet.getByLabel('名前', { exact: true })).toHaveValue('次郎');
  expect(yabu.published.filter((event) => event.kind === 0 && event.pubkey === me.pubkey)).toEqual([]);
  expect(wallet.requests).toEqual([]);
  expect(await page.evaluate((key) => localStorage.getItem(key), `contacts.nwc.${me.pubkey}`)).toBeNull();
  expect(errors).toEqual([]);
});
