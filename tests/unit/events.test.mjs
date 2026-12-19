import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventId, isNewer, isValidEvent, isWellFormed, latestBy, newest } from '../../app/events.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const ALICE = keyFromSeed(0x11);

test('isWellFormed：形と id だけを見る（署名は見ない。保存したものを読むときに使う）', () => {
  const event = signed(ALICE.sk, { kind: 3, tags: [['p', 'a'.repeat(64)]] });
  assert.equal(isWellFormed(event), true);
  assert.equal(isWellFormed({ ...event, content: 'すり替え' }), false); // id が合わない
  assert.equal(isWellFormed({ ...event, tags: [['p', 1]] }), false); // タグは文字列だけ
  assert.equal(isWellFormed(null), false);
  // 署名だけ合わないもの：形と id は合うので通す（署名は、受け取ったときに isValidEvent で確かめてある）
  const badSig = { ...event, sig: '00'.repeat(64) };
  assert.equal(isWellFormed(badSig), true);
  assert.equal(isValidEvent(badSig), false);
});

test('isValidEvent：形・id・署名が合うものだけ通す', () => {
  const event = signed(ALICE.sk, { kind: 3, tags: [['p', 'a'.repeat(64)]] });
  assert.equal(isValidEvent(event), true);
  assert.equal(isValidEvent({ ...event, content: 'すり替え' }), false); // id が合わない
  assert.equal(isValidEvent({ ...event, sig: '00'.repeat(64) }), false); // 署名が合わない
  assert.equal(isValidEvent({ ...event, tags: [['p', 1]] }), false); // タグは文字列だけ
  assert.equal(isValidEvent({ ...event, kind: 70000 }), false); // 種類の範囲
  assert.equal(isValidEvent({ ...event, created_at: -1 }), false); // 時刻
  assert.equal(isValidEvent({ ...event, pubkey: 'XYZ' }), false); // 公開鍵の形
  assert.equal(isValidEvent(null), false);
});

test('新しさ：時刻が新しいもの、同じ時刻なら id の小さい方（NIP-01）', () => {
  const older = signed(ALICE.sk, { created_at: 100 });
  const newer = signed(ALICE.sk, { created_at: 200 });
  assert.equal(newest([older, newer]), newer);
  assert.equal(newest([]), null);
  const a = { id: `${'0'.repeat(63)}a`, created_at: 5 };
  const b = { id: `${'0'.repeat(63)}b`, created_at: 5 };
  assert.equal(isNewer(a, b), true);
  assert.equal(newest([b, a]), a);
});

test('latestBy：キーごとに最新の1件だけを残す', () => {
  const first = signed(ALICE.sk, { kind: 0, created_at: 10, content: '{"name":"古い"}' });
  const second = signed(ALICE.sk, { kind: 0, created_at: 20, content: '{"name":"新しい"}' });
  assert.equal(latestBy([first, second], (event) => event.pubkey).get(ALICE.pubkey), second);
});

test('eventId は署名したときの id と同じになる', () => {
  const event = signed(ALICE.sk, { content: 'x' });
  assert.equal(eventId(event), event.id);
});
