import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanBody,
  cleanLine,
  displayName,
  hueFromPubkey,
  httpsUrl,
  initialOf,
  nip05Parts,
  sectionKeyOf,
} from '../../app/format.js';

const PUBKEY = 'a'.repeat(64);

test('名前は display_name → name の順に使い、制御文字と改行を取り除く', () => {
  assert.equal(displayName({ pubkey: PUBKEY, display_name: '  太郎\n‮です ', name: 'taro' }), '太郎 です');
  assert.equal(displayName({ pubkey: PUBKEY, name: 'taro' }), 'taro');
});

test('名前がないときは省略したNostr IDを出す', () => {
  assert.match(displayName({ pubkey: PUBKEY }), /^npub1.+….{4}$/);
});

test('確認済みでないアドレスは名前に使わない', () => {
  assert.match(displayName({ pubkey: PUBKEY, nip05: 'alice@example.com' }), /^npub1/);
  assert.equal(displayName({ pubkey: PUBKEY, nip05: 'alice@example.com', nip05Verified: true }), 'alice');
});

test('NIP-05 の _@domain はドメインだけを表示する', () => {
  assert.equal(nip05Parts('_@example.com').label, 'example.com');
  assert.equal(nip05Parts('alice@example.com').label, 'alice@example.com');
  assert.equal(nip05Parts('not an address'), null);
});

test('本文は改行を残し、制御文字だけを取り除く', () => {
  assert.equal(cleanBody('一行目\r\n二行目\u0007'), '一行目\n二行目');
  assert.equal(cleanLine('a\nb\tc'), 'a b c');
});

test('https 以外のURLは受け付けない', () => {
  assert.equal(httpsUrl('https://example.com/a.png'), 'https://example.com/a.png');
  assert.equal(httpsUrl('javascript:alert(1)'), null);
  assert.equal(httpsUrl('http://example.com'), null);
});

test('色相は公開鍵の先頭2バイトを360で割った余り', () => {
  assert.equal(hueFromPubkey('ffff' + 'a'.repeat(60)), 65535 % 360);
});

test('頭文字は書記素単位で取り、英字は大文字にする', () => {
  assert.equal(initialOf('alice'), 'A');
  assert.equal(initialOf('👨‍👩‍👧 family'), '👨‍👩‍👧');
});

test('一覧の見出しは英字・かなの行・#に分ける', () => {
  assert.equal(sectionKeyOf('alice'), 'A');
  assert.equal(sectionKeyOf('こしあん'), 'か');
  assert.equal(sectionKeyOf('コシアン'), 'か');
  assert.equal(sectionKeyOf('漢字'), '#');
  assert.equal(sectionKeyOf('123'), '#');
});
