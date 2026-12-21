// ノート（連絡先カード）の Post のリンク（app/post-link.js。issue #23）。Post は公開鍵（16進の64字）で人のページを開き、npub は受けない。
// ここではモックの値だけを使う（ブラウザや本物のリレーには触らない）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { POST_ORIGIN, noteAction, postMentionUrl, postPersonUrl } from '../../app/post-link.js';

const HEX = 'a'.repeat(64);

test('Post のその人のページは、16進の公開鍵を #/person/ に入れた https の URL', () => {
  assert.equal(POST_ORIGIN, 'https://www.npost.xyz');
  assert.equal(postPersonUrl(HEX), `https://www.npost.xyz/#/person/${HEX}`);
});

test('大文字の16進は小文字にそろえる（Post が受ける形）', () => {
  assert.equal(postPersonUrl('A'.repeat(64)), `https://www.npost.xyz/#/person/${'a'.repeat(64)}`);
});

test('形が合わないものは作らない（npub、長さが違う、16進でない文字、空、なし）', () => {
  assert.equal(postPersonUrl('npub1mockmockmockmockmockmockmockmockmockmockmockmockmockmockmockabc'), null);
  assert.equal(postPersonUrl('a'.repeat(63)), null);
  assert.equal(postPersonUrl('a'.repeat(65)), null);
  assert.equal(postPersonUrl('g'.repeat(64)), null);
  assert.equal(postPersonUrl(''), null);
  assert.equal(postPersonUrl(undefined), null);
  assert.equal(postPersonUrl(null), null);
});

test('メンションの新規ポスト：その人のページの後ろに /compose（issue #20）', () => {
  assert.equal(postMentionUrl(HEX), `https://www.npost.xyz/#/person/${HEX}/compose`);
  assert.equal(postMentionUrl('npub1mock'), null);
});

test('ノートのボタン：形が合う公開鍵なら、その人へのメンションの新規ポストを押せる', () => {
  assert.deepEqual(noteAction(HEX), { href: `https://www.npost.xyz/#/person/${HEX}/compose`, disabled: false });
});

test('ノートのボタン：形が合わない公開鍵なら、押せない（href なし）', () => {
  assert.deepEqual(noteAction('npub1mock'), { href: null, disabled: true });
});
