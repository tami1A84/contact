import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nsecFromHex } from '../../app/bech32.js';
import { parseSecret } from '../../app/secret.js';
import { keyFromSeed } from '../support/signing.mjs';

const KEY = keyFromSeed(0x77);
const HEX = Buffer.from(KEY.sk).toString('hex');

test('16進の秘密鍵を読み、公開鍵を求める（大文字や前後の空白も可）', () => {
  const result = parseSecret(`  ${HEX.toUpperCase()}\n`);
  assert.equal(result.pubkey, KEY.pubkey);
  assert.equal(result.bytes.length, 32);
});

test('nsec（bech32）も読む。チェックサムが違えば読まない', () => {
  const nsec = nsecFromHex(HEX);
  assert.equal(parseSecret(nsec).pubkey, KEY.pubkey);
  const last = nsec.at(-1);
  const broken = nsec.slice(0, -1) + (last === 'q' ? 'p' : 'q');
  assert.equal(parseSecret(broken), null);
});

test('形が合わないものと、範囲外（0 や n 以上）は読まない', () => {
  assert.equal(parseSecret(''), null);
  assert.equal(parseSecret('hello'), null);
  assert.equal(parseSecret('00'.repeat(32)), null);
  assert.equal(parseSecret('ff'.repeat(32)), null);
  assert.equal(parseSecret(`${HEX}00`), null);
});
