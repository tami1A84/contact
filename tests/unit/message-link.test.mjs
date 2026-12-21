// メッセージ（連絡先カード）の、メッセージのアプリのリンク（app/message-link.js。issue #20）。メッセージは npub で会話を開き、16進は受けない。
// ここではモックの値だけを使う（ブラウザや本物のリレーには触らない）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_ORIGIN, messageAction, messageThreadUrl } from '../../app/message-link.js';
import { npubOf } from '../../app/format.js';

const HEX = 'a'.repeat(64);

test('メッセージのその人との会話は、npub を #/c/ に入れた https の URL', () => {
  assert.equal(MESSAGE_ORIGIN, 'https://www.nmessage.xyz');
  const npub = npubOf(HEX);
  assert.match(npub, /^npub1[02-9ac-hj-np-z]+$/);
  assert.equal(messageThreadUrl(HEX), `https://www.nmessage.xyz/#/c/${npub}`);
});

test('大文字の16進でも、同じ npub にする', () => {
  assert.equal(messageThreadUrl('A'.repeat(64)), messageThreadUrl(HEX));
});

test('形が合わないものは作らない（npub、長さが違う、16進でない文字、空、なし）', () => {
  assert.equal(messageThreadUrl('npub1mockmockmockmockmockmockmockmockmockmockmockmockmockmockmockabc'), null);
  assert.equal(messageThreadUrl('a'.repeat(63)), null);
  assert.equal(messageThreadUrl('a'.repeat(65)), null);
  assert.equal(messageThreadUrl('g'.repeat(64)), null);
  assert.equal(messageThreadUrl(''), null);
  assert.equal(messageThreadUrl(undefined), null);
  assert.equal(messageThreadUrl(null), null);
});

test('メッセージのボタン：形が合う公開鍵なら、その人との会話を押せる', () => {
  assert.deepEqual(messageAction(HEX), { href: `https://www.nmessage.xyz/#/c/${npubOf(HEX)}`, disabled: false });
});

test('メッセージのボタン：形が合わない公開鍵なら、押せない（href なし）', () => {
  assert.deepEqual(messageAction('npub1mock'), { href: null, disabled: true });
});
