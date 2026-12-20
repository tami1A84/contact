import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payWithWebln, weblnAvailable } from '../../app/webln.js';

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
