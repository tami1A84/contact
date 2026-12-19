import test from 'node:test';
import assert from 'node:assert/strict';
import { hexFromNpub, npubFromHex } from '../../app/bech32.js';

// NIP-19 の例（公開鍵とnpubの組）
const HEX = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';
const NPUB = 'npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6';

test('npub と公開鍵（16進）を相互に変換できる', () => {
  assert.equal(npubFromHex(HEX), NPUB);
  assert.equal(hexFromNpub(NPUB), HEX);
});

test('チェックサムが合わない npub は拒否する', () => {
  assert.throws(() => hexFromNpub(`${NPUB.slice(0, -1)}q`));
});

test('16進の長さが違う公開鍵は拒否する', () => {
  assert.throws(() => npubFromHex('abcd'));
});
