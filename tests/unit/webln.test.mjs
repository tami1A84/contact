import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payWithWebln, weblnAvailable } from '../../app/webln.js';
import { sendZap } from '../../app/zap.js';

const PR = 'lnbc1000n1pjwebln0000000000000000000000000000000000000000000000';

test('WebLN：拡張が無ければ使えない、あれば使える', () => {
  assert.equal(weblnAvailable({}), false);
  assert.equal(weblnAvailable({ webln: { sendPayment: () => {} } }), true);
});

test('WebLN：有効にしてから請求書を払い、preimage を小文字で返す', async () => {
  const calls = [];
  const win = {
    webln: {
      enable: async () => calls.push('enable'),
      sendPayment: async (pr) => {
        calls.push(pr);
        return { preimage: 'AB'.repeat(32) };
      },
    },
  };
  const result = await payWithWebln(PR, win);
  assert.deepEqual(calls, ['enable', PR]);
  assert.deepEqual(result, { preimage: 'ab'.repeat(32) });
});

test('WebLN：拡張が無い、または preimage が無いときは失敗', async () => {
  await assert.rejects(payWithWebln(PR, {}), /webln-missing/);
  await assert.rejects(payWithWebln(PR, { webln: { sendPayment: async () => ({}) } }), /webln-no-preimage/);
});

test('WebLN：入れた金額と違う請求書は、ブラウザのウォレットに渡さない。同じなら渡す', async () => {
  const asked = [];
  const win = { webln: { sendPayment: async (pr) => (asked.push(pr), { preimage: 'ab'.repeat(32) }) } };
  const send = (pr) =>
    sendZap({
      recipientLud16: 'alice@alice.example.com',
      recipientPubkey: 'a'.repeat(64),
      senderPubkey: 'b'.repeat(64),
      sats: 21,
      relays: ['wss://relay.example.com/'],
      signEvent: async () => assert.fail('署名は要らない'),
      pay: (invoice) => payWithWebln(invoice, win),
      fetchImpl: async (url) => ({
        ok: true,
        status: 200,
        json: async () => (String(url).includes('/.well-known/') ? { tag: 'payRequest', callback: 'https://pay.example.com/cb', minSendable: 1000, maxSendable: 100_000_000, metadata: '[]' } : { pr }),
      }),
    });
  await assert.rejects(send('lnbc10m1pjzap0000'), (e) => e.code === 'invoice-amount');
  assert.deepEqual(asked, []);
  assert.equal((await send('lnbc210n1pjzap0000')).paid, true);
  assert.deepEqual(asked, ['lnbc210n1pjzap0000']);
});
