import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ZapError, buildZapRequestTemplate, choosePaymentPath, parseSatsInput, satsToMsat, isPaymentUncertain, sendZap } from '../../app/zap.js';
import { LnurlError } from '../../app/lnurl.js';
import { isValidEvent } from '../../app/events.js';
import { publicKeyOf, signWithSecret } from '../../app/local-sign.js';

const SENDER_SECRET = '0'.repeat(62) + '11';
const SENDER_PUB = publicKeyOf(SENDER_SECRET);
const RECIPIENT_PUB = publicKeyOf('0'.repeat(62) + '12');
const NOSTR_PUB = publicKeyOf('0'.repeat(62) + '13');
const RELAY = 'wss://relay.example.com/';
const PR = 'lnbc210n1pjzap0000000000000000000000000000000000000000000000000';

function mockFetch(payParams) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('https://alice.example.com/.well-known/lnurlp/')) {
      return { ok: true, status: 200, json: async () => payParams };
    }
    if (String(url).startsWith('https://pay.example.com/cb')) {
      return { ok: true, status: 200, json: async () => ({ pr: PR }) };
    }
    throw new Error(`unexpected ${url}`);
  };
  return { fetchImpl, calls };
}

const baseParams = {
  tag: 'payRequest',
  callback: 'https://pay.example.com/cb',
  minSendable: 1000,
  maxSendable: 10_000_000,
  commentAllowed: 100,
  allowsNostr: true,
  nostrPubkey: NOSTR_PUB,
};

test('金額：sats を msat にする。0 や小数は bad-amount', () => {
  assert.equal(satsToMsat(21), 21_000);
  assert.throws(() => satsToMsat(0), (e) => e instanceof ZapError && e.code === 'bad-amount');
  assert.throws(() => satsToMsat(1.5), (e) => e.code === 'bad-amount');
  assert.throws(() => satsToMsat(9_007_199_254_741), (e) => e.code === 'bad-amount');
});

test('金額の入力：整数の数字だけ受ける（前後の空白と全角は可）。空・0・符号・小数・単位・区切りは bad-amount', () => {
  assert.equal(parseSatsInput('250'), 250);
  assert.equal(parseSatsInput(' ２５０ '), 250);
  for (const text of ['', '  ', '0', '-5', '1.5', '1e3', '12円', '1,000', undefined]) {
    assert.throws(() => parseSatsInput(text), (e) => e instanceof ZapError && e.code === 'bad-amount', JSON.stringify(text));
  }
});

test('依頼の下書き：p・amount・relays のタグ、内容は前後の空白を除く', () => {
  const template = buildZapRequestTemplate({
    senderPubkey: SENDER_PUB,
    recipientPubkey: RECIPIENT_PUB,
    amountMsat: 21_000,
    relays: ['wss://relay.example.com', 'ws://bad.example.com', 'wss://relay.example.com'],
    comment: '  ありがとう  ',
    createdAt: 1_800_000_000,
  });
  assert.equal(template.kind, 9734);
  assert.equal(template.pubkey, SENDER_PUB);
  assert.deepEqual(template.tags, [
    ['p', RECIPIENT_PUB],
    ['amount', '21000'],
    ['relays', RELAY],
  ]);
  assert.equal(template.content, 'ありがとう');
});

test('依頼の下書き：一言が長すぎる、またはリレーが無いときは作らない', () => {
  const base = { senderPubkey: SENDER_PUB, recipientPubkey: RECIPIENT_PUB, amountMsat: 1000, createdAt: 1 };
  assert.throws(() => buildZapRequestTemplate({ ...base, relays: [RELAY], comment: 'あ'.repeat(201) }), (e) => e.code === 'comment-too-long');
  assert.throws(() => buildZapRequestTemplate({ ...base, relays: ['ws://only.example.com'] }), (e) => e.code === 'no-relay');
});

test('支払いの経路：NWC があれば NWC、なければ WebLN、どちらも無ければ請求書', () => {
  assert.equal(choosePaymentPath({ hasNwc: true, hasWebln: true }), 'nwc');
  assert.equal(choosePaymentPath({ hasNwc: false, hasWebln: true }), 'webln');
  assert.equal(choosePaymentPath({ hasNwc: false, hasWebln: false }), 'invoice');
});

test('送る：依頼に署名して、請求書の callback に渡し、受け取った pr を支払う', async () => {
  const { fetchImpl, calls } = mockFetch(baseParams);
  const paid = [];
  const result = await sendZap({
    recipientLud16: 'alice@alice.example.com',
    recipientPubkey: RECIPIENT_PUB,
    senderPubkey: SENDER_PUB,
    sats: 21,
    comment: 'ありがとう',
    relays: [RELAY],
    signEvent: async (template) => signWithSecret(template, SENDER_SECRET),
    pay: async (pr) => {
      paid.push(pr);
      return { preimage: 'cd'.repeat(32) };
    },
    fetchImpl,
    now: 1_800_000_000,
  });
  assert.deepEqual(paid, [PR]);
  assert.equal(result.amountMsat, 21_000);
  assert.equal(result.preimage, 'cd'.repeat(32));
  assert.match(result.zapRequestId, /^[0-9a-f]{64}$/);
  const sentZapRequest = JSON.parse(new URL(calls[1]).searchParams.get('nostr'));
  assert.equal(sentZapRequest.id, result.zapRequestId);
  assert.equal(isValidEvent(sentZapRequest), true);
  assert.equal(sentZapRequest.content, 'ありがとう');
});

test('送る：相手が Zap の記録を受けないときは、依頼に署名せず、一言は請求書の comment に入れる', async () => {
  const { fetchImpl, calls } = mockFetch({ ...baseParams, allowsNostr: false, nostrPubkey: undefined });
  let signed = false;
  await sendZap({
    recipientLud16: 'alice@alice.example.com',
    recipientPubkey: RECIPIENT_PUB,
    senderPubkey: SENDER_PUB,
    sats: 21,
    comment: 'hi',
    relays: [RELAY],
    signEvent: async () => {
      signed = true;
      throw new Error('should not sign');
    },
    pay: async () => ({ preimage: 'ee'.repeat(32) }),
    fetchImpl,
  });
  assert.equal(signed, false);
  const url = new URL(calls[1]);
  assert.equal(url.searchParams.get('nostr'), null);
  assert.equal(url.searchParams.get('comment'), 'hi');
});

test('送る：金額が範囲の外なら、支払いの前に止まる', async () => {
  const { fetchImpl } = mockFetch({ ...baseParams, maxSendable: 5000 });
  let paid = false;
  await assert.rejects(
    sendZap({
      recipientLud16: 'alice@alice.example.com',
      recipientPubkey: RECIPIENT_PUB,
      senderPubkey: SENDER_PUB,
      sats: 21,
      relays: [RELAY],
      signEvent: async (template) => signWithSecret(template, SENDER_SECRET),
      pay: async () => {
        paid = true;
        return { preimage: 'ff'.repeat(32) };
      },
      fetchImpl,
    }),
    (e) => e instanceof LnurlError && e.code === 'amount-range',
  );
  assert.equal(paid, false);
});

test('送る：支払いが失敗したら、その失敗を返す', async () => {
  const { fetchImpl } = mockFetch(baseParams);
  await assert.rejects(
    sendZap({
      recipientLud16: 'alice@alice.example.com',
      recipientPubkey: RECIPIENT_PUB,
      senderPubkey: SENDER_PUB,
      sats: 21,
      relays: [RELAY],
      signEvent: async (template) => signWithSecret(template, SENDER_SECRET),
      pay: async () => {
        throw new Error('wallet-down');
      },
      fetchImpl,
    }),
    /wallet-down/,
  );
});

test('送る：請求書の金額が、入れた金額と違うとき・書いていないときは、ウォレットに渡さない', async () => {
  for (const pr of ['lnbc10m1pjzap0000', 'lnbc220n1pjzap0000', 'lnbc1pjzap0000']) {
    const paid = [];
    const fetchImpl = async (url) => ({
      ok: true,
      status: 200,
      json: async () => (String(url).includes('/.well-known/') ? { tag: 'payRequest', callback: 'https://pay.example.com/cb', minSendable: 1000, maxSendable: 100_000_000, metadata: '[]' } : { pr }),
    });
    await assert.rejects(
      sendZap({
        recipientLud16: 'alice@alice.example.com',
        recipientPubkey: RECIPIENT_PUB,
        senderPubkey: SENDER_PUB,
        sats: 21,
        relays: [RELAY],
        signEvent: async () => assert.fail('署名は要らない'),
        pay: async (invoice) => paid.push(invoice),
        fetchImpl,
      }),
      (e) => e.code === 'invoice-amount',
    );
    assert.deepEqual(paid, [], pr);
  }
});

test('払えたか分からない失敗だけを見分ける（二重に払わないため）', () => {
  for (const code of ['timeout', 'bad-response', 'webln-no-preimage']) assert.equal(isPaymentUncertain({ code }), true, code);
  for (const code of ['wallet-error', 'relay-unreachable', 'invoice-amount', 'network']) assert.equal(isPaymentUncertain({ code }), false, code);
  assert.equal(isPaymentUncertain(new Error('x')), false);
});
