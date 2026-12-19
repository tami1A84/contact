import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planListDelete } from '../../app/list-write.js';
import { parseLists } from '../../app/read-model.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x33);
const OTHER = keyFromSeed(0x44);
const NOW = 1800000000;

// 送る直前に取り直した、ご自身の公開リスト（署名つき）
const listEvent = (extra = {}) =>
  signed(OWNER.sk, { kind: 30000, created_at: NOW - 100, tags: [['d', 'l-1'], ['title', '家族']], content: '', ...extra });

test('ご自身のリストを消す依頼（kind:5）：a タグで「30000:作者:d」を指し、k で種類を書く。時刻はリストより後', () => {
  const result = planListDelete({ latest: listEvent(), me: OWNER.pubkey, change: { d: 'l-1' }, now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.deepEqual(result.template, {
    kind: 5,
    created_at: NOW,
    tags: [
      ['a', `30000:${OWNER.pubkey}:l-1`],
      ['k', '30000'],
    ],
    content: '',
  });
});

test('削除の時刻は、リストの時刻より必ず後（同じ秒や、リストより前の時刻でも）', () => {
  const result = planListDelete({ latest: listEvent({ created_at: NOW + 20 }), me: OWNER.pubkey, change: { d: 'l-1' }, now: NOW });
  assert.equal(result.template.created_at, NOW + 21);
});

test('リストが読めなければ、消す依頼は作らない（no-latest）', () => {
  assert.equal(planListDelete({ latest: null, me: OWNER.pubkey, change: { d: 'l-1' }, now: NOW }).reason, 'no-latest');
});

test('ほかの人のリスト、ほかの d、種類違い、中身のある（自分だけの）リストは消さない', () => {
  const theirs = signed(OTHER.sk, { kind: 30000, created_at: NOW - 100, tags: [['d', 'l-1']], content: '' });
  const contacts = signed(OWNER.sk, { kind: 3, created_at: NOW - 100, tags: [], content: '' });
  assert.equal(planListDelete({ latest: theirs, me: OWNER.pubkey, change: { d: 'l-1' }, now: NOW }).reason, 'wrong-event');
  assert.equal(planListDelete({ latest: contacts, me: OWNER.pubkey, change: { d: 'l-1' }, now: NOW }).reason, 'wrong-event');
  assert.equal(planListDelete({ latest: listEvent(), me: OWNER.pubkey, change: { d: 'l-2' }, now: NOW }).reason, 'wrong-list');
  assert.equal(
    planListDelete({ latest: listEvent({ content: 'ciphertext' }), me: OWNER.pubkey, change: { d: 'l-1' }, now: NOW }).reason,
    'private',
  );
});

test('d が無い、または自分の公開鍵の形でなければ、作らない', () => {
  assert.equal(planListDelete({ latest: listEvent(), me: OWNER.pubkey, change: {}, now: NOW }).reason, 'bad-id');
  assert.equal(planListDelete({ latest: listEvent(), me: 'abc', change: { d: 'l-1' }, now: NOW }).reason, 'no-account');
});

test('読み込み：消す依頼のあとのリストは出さない。依頼より後に書き直したリストは出す（ほかの端末で書いた場合）', () => {
  const removed = signed(OWNER.sk, { kind: 30000, created_at: 100, tags: [['d', 'gone'], ['title', '消す']], content: '' });
  const again = signed(OWNER.sk, { kind: 30000, created_at: 300, tags: [['d', 'again'], ['title', '書き直し']], content: '' });
  const oldRemoval = signed(OWNER.sk, { kind: 5, created_at: 200, tags: [['a', `30000:${OWNER.pubkey}:again`]], content: '' });
  const removal = signed(OWNER.sk, { kind: 5, created_at: 200, tags: [['a', `30000:${OWNER.pubkey}:gone`]], content: '' });
  const lists = parseLists([removed, again], [removal, oldRemoval]);
  assert.deepEqual(
    lists.map((list) => list.d),
    ['again'],
  );
});

test('読み込み：壊れた削除の記録（a タグが別の種類・別の作者・形が違う）は、効かない', () => {
  const removed = signed(OWNER.sk, { kind: 30000, created_at: 100, tags: [['d', 'keep'], ['title', '残す']], content: '' });
  const wrongKind = signed(OWNER.sk, { kind: 5, created_at: 200, tags: [['a', `1:${OWNER.pubkey}:keep`]], content: '' });
  const wrongAuthor = signed(OWNER.sk, { kind: 5, created_at: 200, tags: [['a', `30000:${OTHER.pubkey}:keep`]], content: '' });
  const noD = signed(OWNER.sk, { kind: 5, created_at: 200, tags: [['a', `30000:${OWNER.pubkey}`]], content: '' });
  const lists = parseLists([removed], [wrongKind, wrongAuthor, noD]);
  assert.deepEqual(
    lists.map((list) => list.d),
    ['keep'],
  );
});
