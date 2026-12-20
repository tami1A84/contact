import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NwcError,
  buildPayInvoiceRequest,
  parseNwcUri,
  payInvoiceWithNwc,
} from '../../app/nwc.js';
import { isValidEvent } from '../../app/events.js';
import { nip04Decrypt, nip04Encrypt } from '../../app/nip04.js';
import { publicKeyOf, signWithSecret } from '../../app/local-sign.js';

const WALLET_SECRET = '0'.repeat(62) + '03';
const CLIENT_SECRET = '0'.repeat(62) + '05';
const ATTACKER_SECRET = '0'.repeat(62) + '07';
const WALLET_PUB = publicKeyOf(WALLET_SECRET);
const CLIENT_PUB = publicKeyOf(CLIENT_SECRET);
const RELAY = 'wss://wallet.example.com/';
const INVOICE = 'lnbc10n1pjtestinvoice0000000000000000000000000000000000000000';
const PREIMAGE = 'ab'.repeat(32);

const uriWith = (relays = [RELAY], secret = CLIENT_SECRET) =>
  `nostr+walletconnect://${WALLET_PUB}?${relays.map((r) => `relay=${encodeURIComponent(r)}`).join('&')}&secret=${secret}`;

// 仮のウォレットのリレー。依頼（EVENT）を受けると、ウォレットの返事を作って送る
function fakeWalletRelay({ mode = 'reply', body = { result_type: 'pay_invoice', error: null, result: { preimage: PREIMAGE } }, signerSecret = WALLET_SECRET } = {}) {
  const seen = { urls: [], requests: [], filters: [] };
  class FakeSocket {
    constructor(url) {
      seen.urls.push(url);
      this.url = url;
      this.readyState = 0;
      this.sub = null;
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.();
      }, 0);
    }
    send(text) {
      const message = JSON.parse(text);
      if (message[0] === 'REQ') {
        this.sub = message[1];
        seen.filters.push(message[2]);
        return;
      }
      if (message[0] !== 'EVENT') return;
      const request = message[1];
      seen.requests.push(request);
      if (mode === 'reject') {
        this.onmessage({ data: JSON.stringify(['OK', request.id, false, 'blocked']) });
        return;
      }
      this.onmessage({ data: JSON.stringify(['OK', request.id, true, '']) });
      if (mode === 'silent') return;
      (async () => {
        const content = await nip04Encrypt(WALLET_SECRET, CLIENT_PUB, JSON.stringify(body));
        const event = signWithSecret(
          { kind: 23195, created_at: request.created_at + 1, tags: [['p', CLIENT_PUB], ['e', request.id]], content },
          signerSecret,
        );
        this.onmessage({ data: JSON.stringify(['EVENT', this.sub, event]) });
      })();
    }
    close() {
      this.readyState = 3;
    }
  }
  return { WebSocketImpl: FakeSocket, seen };
}

test('接続文字列：ウォレットの公開鍵、リレー、秘密、クライアントの公開鍵を読む', () => {
  const connection = parseNwcUri(uriWith());
  assert.equal(connection.walletPubkey, WALLET_PUB);
  assert.deepEqual(connection.relays, [RELAY]);
  assert.equal(connection.secret, CLIENT_SECRET);
  assert.equal(connection.clientPubkey, CLIENT_PUB);
});

test('接続文字列：nostrwalletconnect:// も受け、リレーは重なりを外し、ws:// は捨てる', () => {
  const raw = `nostrwalletconnect://${WALLET_PUB}?relay=${encodeURIComponent('wss://a.example.com')}&relay=${encodeURIComponent(RELAY)}&relay=${encodeURIComponent('ws://insecure.example.com')}&relay=${encodeURIComponent('wss://a.example.com')}&secret=${CLIENT_SECRET}`;
  const connection = parseNwcUri(raw);
  assert.deepEqual(connection.relays, ['wss://a.example.com/', RELAY]);
});

test('接続文字列：形が違うものは null（秘密の値は例外に出さない）', () => {
  assert.equal(parseNwcUri('https://example.com/?secret=' + CLIENT_SECRET), null);
  assert.equal(parseNwcUri(`nostr+walletconnect://xyz?relay=${encodeURIComponent(RELAY)}&secret=${CLIENT_SECRET}`), null);
  assert.equal(parseNwcUri(`nostr+walletconnect://${WALLET_PUB}?relay=${encodeURIComponent(RELAY)}&secret=1234`), null);
  assert.equal(parseNwcUri(`nostr+walletconnect://${WALLET_PUB}?relay=${encodeURIComponent('ws://only.example.com')}&secret=${CLIENT_SECRET}`), null);
  assert.equal(parseNwcUri(`nostr+walletconnect://${WALLET_PUB}?secret=${CLIENT_SECRET}`), null);
  assert.equal(parseNwcUri(null), null);
});

test('支払いの依頼：kind 23194、ウォレットへの p タグ、署名が正しく、内容は NIP-04 で invoice を含む', async () => {
  const request = await buildPayInvoiceRequest({ secret: CLIENT_SECRET, walletPubkey: WALLET_PUB, invoice: INVOICE, createdAt: 1_800_000_000 });
  assert.equal(request.kind, 23194);
  assert.equal(request.pubkey, CLIENT_PUB);
  assert.deepEqual(request.tags, [['p', WALLET_PUB]]);
  assert.equal(isValidEvent(request), true);
  const body = JSON.parse(await nip04Decrypt(WALLET_SECRET, CLIENT_PUB, request.content));
  assert.deepEqual(body, { method: 'pay_invoice', params: { invoice: INVOICE } });
});

test('支払いの依頼：請求書の形が違うものは作らない', async () => {
  await assert.rejects(buildPayInvoiceRequest({ secret: CLIENT_SECRET, walletPubkey: WALLET_PUB, invoice: 'not an invoice' }), NwcError);
});

test('支払い：ウォレットの返事が来たら、その preimage を返す。依頼は接続先のリレーへ、返事の窓（REQ）は依頼の id で絞る', async () => {
  const relay = fakeWalletRelay();
  const result = await payInvoiceWithNwc({ uri: uriWith(), invoice: INVOICE, now: 1_800_000_000, WebSocketImpl: relay.WebSocketImpl });
  assert.deepEqual(result, { preimage: PREIMAGE, feesPaid: null });
  assert.deepEqual(relay.seen.urls, [RELAY]);
  assert.equal(relay.seen.requests.length, 1);
  assert.equal(relay.seen.filters[0]['#e'][0], relay.seen.requests[0].id);
  assert.deepEqual(relay.seen.filters[0].authors, [WALLET_PUB]);
});

test('支払い：ウォレットがエラーを返したら、そのコードを wallet-error で返す', async () => {
  const relay = fakeWalletRelay({ body: { result_type: 'pay_invoice', error: { code: 'INSUFFICIENT_BALANCE', message: 'x' }, result: null } });
  await assert.rejects(
    payInvoiceWithNwc({ uri: uriWith(), invoice: INVOICE, WebSocketImpl: relay.WebSocketImpl }),
    (error) => error instanceof NwcError && error.code === 'wallet-error' && error.detail === 'INSUFFICIENT_BALANCE',
  );
});

test('支払い：ウォレットが返事をしなければ、時間切れ（timeout）', async () => {
  const relay = fakeWalletRelay({ mode: 'silent' });
  await assert.rejects(
    payInvoiceWithNwc({ uri: uriWith(), invoice: INVOICE, timeoutMs: 60, WebSocketImpl: relay.WebSocketImpl }),
    (error) => error instanceof NwcError && error.code === 'timeout',
  );
});

test('支払い：ウォレットの鍵で署名されていない返事は捨てる（なりすましは時間切れになる）', async () => {
  const relay = fakeWalletRelay({ signerSecret: ATTACKER_SECRET });
  await assert.rejects(
    payInvoiceWithNwc({ uri: uriWith(), invoice: INVOICE, timeoutMs: 80, WebSocketImpl: relay.WebSocketImpl }),
    (error) => error instanceof NwcError && error.code === 'timeout',
  );
});

test('支払い：リレーが依頼を断ったら、relay-unreachable（理由つき）', async () => {
  const relay = fakeWalletRelay({ mode: 'reject' });
  await assert.rejects(
    payInvoiceWithNwc({ uri: uriWith(), invoice: INVOICE, timeoutMs: 500, WebSocketImpl: relay.WebSocketImpl }),
    (error) => error instanceof NwcError && error.code === 'relay-unreachable' && error.message.includes('rejected'),
  );
});

test('支払い：接続文字列が読めないときは invalid-uri', async () => {
  await assert.rejects(payInvoiceWithNwc({ uri: 'bogus', invoice: INVOICE }), (error) => error.code === 'invalid-uri');
});
