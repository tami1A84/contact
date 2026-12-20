import test from 'node:test';
import assert from 'node:assert/strict';
import { npubFromHex, nsecFromHex } from '../../app/bech32.js';
import { personKeyFrom } from '../../app/person-key.js';

const HEX = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';
const NPUB = npubFromHex(HEX);

test('npub1…（Nostr ID）を、公開鍵（16進数）にする', () => {
  assert.equal(personKeyFrom(NPUB), HEX);
  assert.equal(personKeyFrom(`  ${NPUB}\n`), HEX);
});

test('nostr: の付いた npub（QRコードに入る形）も、公開鍵にする', () => {
  assert.equal(personKeyFrom(`nostr:${NPUB}`), HEX);
  assert.equal(personKeyFrom(`NOSTR: ${NPUB}`), HEX);
});

test('64文字の16進数（大文字や前後の空白つきでも）は、そのまま公開鍵にする', () => {
  assert.equal(personKeyFrom(HEX), HEX);
  assert.equal(personKeyFrom(HEX.toUpperCase()), HEX);
  assert.equal(personKeyFrom(` ${HEX} `), HEX);
});

test('Nostr ID でないものは null（URL、秘密鍵、壊れた npub、空）', () => {
  assert.equal(personKeyFrom(''), null);
  assert.equal(personKeyFrom('   '), null);
  assert.equal(personKeyFrom(null), null);
  assert.equal(personKeyFrom(`https://njump.me/${NPUB}`), null);
  // 秘密鍵は、連絡先の追加に使わない（QRコードに入っていても）
  assert.equal(personKeyFrom(nsecFromHex(HEX)), null);
  assert.equal(personKeyFrom(`nostr:${nsecFromHex(HEX)}`), null);
  // 最後の1文字を変えると、チェックサムが合わない
  assert.equal(personKeyFrom(`${NPUB.slice(0, -1)}${NPUB.endsWith('q') ? 'p' : 'q'}`), null);
  assert.equal(personKeyFrom('npub1'), null);
  // 16進数でも、64文字でなければ、またはhexでなければ null
  assert.equal(personKeyFrom(HEX.slice(0, 63)), null);
  assert.equal(personKeyFrom(`${HEX.slice(0, 63)}z`), null);
});
