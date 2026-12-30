import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendZap, zapFailureText } from '../../app/zap.js';
import { LnurlError } from '../../app/lnurl.js';
import { NwcError } from '../../app/nwc.js';
import { publicKeyOf, signWithSecret } from '../../app/local-sign.js';

const SENDER_SECRET = '0'.repeat(62) + '31';
const SENDER_PUB = publicKeyOf(SENDER_SECRET);
const RECIPIENT_PUB = publicKeyOf('0'.repeat(62) + '32');
const NOSTR_PUB = publicKeyOf('0'.repeat(62) + '33');
const RELAY = 'wss://relay.example.com/';
const PR = 'lnbc210n1pjzap0000000000000000000000000000000000000000000000000';
const PREIMAGE = 'ef'.repeat(32);
const DEFAULT_TEXT = 'Zap を送れませんでした。もう一度お試しください。';

const PAY_PARAMS = {
  tag: 'payRequest',
  callback: 'https://pay.example.com/cb',
  minSendable: 1000,
  maxSendable: 100000000,
  metadata: '[]',
  commentAllowed: 0,
  allowsNostr: false,
};

// ライトニングアドレスの窓口を真似る（payRequest と、請求書の callback）
function lnurl(params) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('https://alice.example.com/.well-known/lnurlp/')) {
      return { ok: true, status: 200, json: async () => params };
    }
    if (String(url).startsWith('https://pay.example.com/cb')) {
      return { ok: true, status: 200, json: async () => ({ pr: PR }) };
    }
    throw new Error(`unexpected ${url}`);
  };
  return { fetchImpl, calls };
}

const base = (fetchImpl, extra = {}) => ({
  recipientLud16: 'alice@alice.example.com',
  recipientPubkey: RECIPIENT_PUB,
  senderPubkey: SENDER_PUB,
  sats: 21,
  relays: [RELAY],
  signEvent: async () => assert.fail('署名は要らない'),
  fetchImpl,
  now: 1700000000,
  ...extra,
});

test('外のウォレットで払うとき（pay がない）は、払わずに請求書を返す', async () => {
  const { fetchImpl } = lnurl(PAY_PARAMS);
  const result = await sendZap(base(fetchImpl, { pay: null }));
  assert.deepEqual(result, { amountMsat: 21000, invoice: PR, paid: false, preimage: null, zapRequestId: null });
});

test('払えたときは、請求書と支払いの preimage を返す', async () => {
  const { fetchImpl } = lnurl(PAY_PARAMS);
  const seen = [];
  const result = await sendZap(
    base(fetchImpl, {
      pay: async (pr) => {
        seen.push(pr);
        return { preimage: PREIMAGE };
      },
    }),
  );
  assert.deepEqual(seen, [PR]);
  assert.deepEqual(result, { amountMsat: 21000, invoice: PR, paid: true, preimage: PREIMAGE, zapRequestId: null });
});

test('Zap の記録を受ける相手には、依頼に署名して、その id を返す', async () => {
  const { fetchImpl, calls } = lnurl({ ...PAY_PARAMS, allowsNostr: true, nostrPubkey: NOSTR_PUB });
  const signed = [];
  const result = await sendZap(
    base(fetchImpl, {
      signEvent: async (template) => {
        signed.push(template);
        return signWithSecret(template, SENDER_SECRET);
      },
      pay: null,
    }),
  );
  assert.equal(signed.length, 1);
  assert.equal(signed[0].kind, 9734);
  assert.match(result.zapRequestId, /^[0-9a-f]{64}$/);
  assert.ok(calls[1].includes('nostr='), 'callback に依頼が渡る');
});

test('顔の確認を取り消したときは、送っていないと伝える', () => {
  const error = Object.assign(new Error('The operation was aborted'), { name: 'NotAllowedError' });
  assert.equal(zapFailureText(error), 'Face ID の確認が取り消されたので、送っていません。');
});

test('理由ごとの文：金額・窓口・ウォレットの違いが分かる', () => {
  assert.match(zapFailureText(new LnurlError('amount-range')), /受け取れる金額の外です/);
  assert.match(zapFailureText(new LnurlError('network')), /通信を確かめて/);
  assert.match(zapFailureText(new NwcError('wallet-error', 'INSUFFICIENT_BALANCE')), /残高/);
  // 内訳（detail）は画面に出さない
  assert.equal(zapFailureText(new NwcError('wallet-error', 'INSUFFICIENT_BALANCE')).includes('INSUFFICIENT_BALANCE'), false);
});

test('払えたか分からないときは、ウォレットで確かめるよう伝える', () => {
  for (const code of ['timeout', 'bad-response', 'webln-no-preimage']) {
    const text = zapFailureText(new NwcError(code));
    assert.match(text, /ウォレットで確かめて/, code);
  }
});

test('知っている理由はすべて、既定の文ではない文になる', () => {
  const codes = [
    'bad-amount', 'amount-range', 'bad-range', 'bad-address', 'not-pay-endpoint', 'network', 'http', 'service',
    'bad-json', 'bad-callback', 'bad-invoice', 'invoice-amount', 'invalid-invoice', 'bad-zap-request', 'no-relay', 'comment-too-long',
    'bad-pubkey', 'invalid-uri', 'relay-unreachable', 'rejected', 'timeout', 'wallet-error', 'bad-response',
    'webln-missing', 'webln-no-preimage',
  ];
  for (const code of codes) {
    const withCode = Object.assign(new Error('x'), { code });
    assert.notEqual(zapFailureText(withCode), DEFAULT_TEXT, code);
  }
  assert.equal(zapFailureText(new Error('something unknown')), DEFAULT_TEXT);
});
