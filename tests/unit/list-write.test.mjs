import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_LIST_MEMBERS, memberKeys, newListId, planListWrite } from '../../app/list-write.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x33);
const OTHER = keyFromSeed(0x44);
const A = keyFromSeed(0x51).pubkey;
const B = keyFromSeed(0x52).pubkey;
const NOW = 1800000000;

// 送る直前に取り直した、公開リストの最新（署名つき）
function latestOf(tags, extra = {}) {
  return signed(OWNER.sk, { kind: 30000, created_at: NOW - 100, tags, content: '', ...extra });
}

test('新しいリスト：d と名前を入れ、中身は空で、作成の時刻を付ける（名前の前後の空白は消す）', () => {
  const result = planListWrite({ latest: null, me: OWNER.pubkey, change: { d: 'l-1', title: '  友だち  ' }, now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.deepEqual(result.template, {
    kind: 30000,
    created_at: NOW,
    tags: [
      ['d', 'l-1'],
      ['title', '友だち'],
    ],
    content: '',
  });
});

test('新しいリストには名前が要る。取り除く人を指定したときも断る', () => {
  assert.equal(planListWrite({ latest: null, me: OWNER.pubkey, change: { d: 'l-1' }, now: NOW }).reason, 'bad-title');
  assert.equal(
    planListWrite({ latest: null, me: OWNER.pubkey, change: { d: 'l-1', title: 'x', remove: A }, now: NOW }).reason,
    'nothing-to-remove',
  );
});

test('人を足すと、p タグを1つ足すだけ。ほかのタグと、p タグの余分な項目（リレーの案内など）は残す', () => {
  const latest = latestOf([
    ['d', 'l-1'],
    ['title', '友だち'],
    ['x', 'keep'],
    ['p', B, 'wss://hint.example', 'ぼく'],
  ]);
  const result = planListWrite({ latest, me: OWNER.pubkey, change: { d: 'l-1', add: A }, now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.deepEqual(result.template.tags, [...latest.tags, ['p', A]]);
  assert.equal(result.template.content, '');
});

test('すでにいる人を足すと、タグは変わらず changed は false（送らなくてよい）', () => {
  const latest = latestOf([
    ['d', 'l-1'],
    ['p', A],
    ['p', B],
  ]);
  const result = planListWrite({ latest, me: OWNER.pubkey, change: { d: 'l-1', add: A.toUpperCase() }, now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.changed, false);
  assert.deepEqual(result.template.tags, latest.tags);
});

test('人を消すと、その人の p タグだけを消す（大文字で指定しても一致する）', () => {
  const latest = latestOf([
    ['d', 'l-1'],
    ['p', A],
    ['p', B, 'wss://hint.example'],
  ]);
  const result = planListWrite({ latest, me: OWNER.pubkey, change: { d: 'l-1', remove: A.toUpperCase() }, now: NOW });
  assert.equal(result.ok, true);
  assert.deepEqual(result.template.tags, [
    ['d', 'l-1'],
    ['p', B, 'wss://hint.example'],
  ]);
});

test('最後の1人を消すと、確認が要る（確認すれば通る）', () => {
  const latest = latestOf([
    ['d', 'l-1'],
    ['p', A],
  ]);
  const change = { d: 'l-1', remove: A };
  const blocked = planListWrite({ latest, me: OWNER.pubkey, change, now: NOW });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'shrinks');
  assert.deepEqual([blocked.before, blocked.after], [1, 0]);
  const confirmed = planListWrite({ latest, me: OWNER.pubkey, change, now: NOW, confirmed: true });
  assert.equal(confirmed.ok, true);
  assert.deepEqual(confirmed.template.tags, [['d', 'l-1']]);
});

test('名前の変更は、title のタグだけを置き換える', () => {
  const latest = latestOf([
    ['d', 'l-1'],
    ['title', '友だち'],
    ['p', A],
  ]);
  const result = planListWrite({ latest, me: OWNER.pubkey, change: { d: 'l-1', title: '家族' }, now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.deepEqual(result.template.tags, [
    ['d', 'l-1'],
    ['title', '家族'],
    ['p', A],
  ]);
});

test('中身がある一覧（暗号化された「自分だけ」）は書き換えない', () => {
  const latest = latestOf([['d', 'family'], ['title', '家族']], { content: 'c2VjcmV0P2l2PWFiYw==' });
  const result = planListWrite({ latest, me: OWNER.pubkey, change: { d: 'family', add: A }, now: NOW });
  assert.equal(result.reason, 'private');
});

test('作者が自分でない、または d が違う一覧は書かない', () => {
  const other = signed(OTHER.sk, { kind: 30000, created_at: NOW - 100, tags: [['d', 'l-1']], content: '' });
  assert.equal(planListWrite({ latest: other, me: OWNER.pubkey, change: { d: 'l-1', add: A }, now: NOW }).reason, 'wrong-event');
  const latest = latestOf([['d', 'l-2']]);
  assert.equal(planListWrite({ latest, me: OWNER.pubkey, change: { d: 'l-1', add: A }, now: NOW }).reason, 'wrong-list');
});

test('created_at は、元のリストより必ず新しくする（同じ秒や未来の時刻でも）', () => {
  const latest = latestOf([['d', 'l-1']], { created_at: NOW + 50 });
  const result = planListWrite({ latest, me: OWNER.pubkey, change: { d: 'l-1', add: A }, now: NOW });
  assert.equal(result.template.created_at, NOW + 51);
});

test('不正な公開鍵・長すぎる識別子・上限を超える人数は断る', () => {
  const latest = latestOf([['d', 'l-1']]);
  assert.equal(planListWrite({ latest, me: OWNER.pubkey, change: { d: 'l-1', add: 'not-a-key' }, now: NOW }).reason, 'bad-key');
  assert.equal(planListWrite({ latest, me: OWNER.pubkey, change: { d: 'x'.repeat(65), add: A }, now: NOW }).reason, 'bad-id');
  const full = {
    kind: 30000,
    pubkey: OWNER.pubkey,
    created_at: NOW - 100,
    content: '',
    tags: [['d', 'big'], ...Array.from({ length: MAX_LIST_MEMBERS }, (_, i) => ['p', i.toString(16).padStart(64, '0')])],
  };
  const result = planListWrite({ latest: full, me: OWNER.pubkey, change: { d: 'big', add: A }, now: NOW });
  assert.equal(result.reason, 'too-many');
});

test('memberKeys は小文字にそろえ、公開鍵の形でないものを数えない', () => {
  const keys = memberKeys([
    ['p', A.toUpperCase()],
    ['p', A],
    ['p', 'xyz'],
    ['e', B],
  ]);
  assert.deepEqual([...keys], [A]);
});

test('newListId は、ほかと重ならない形（l- と16進）になる', () => {
  assert.equal(newListId(new Uint8Array([1, 2, 255])), 'l-0102ff');
  assert.match(newListId(), /^l-[0-9a-f]{24}$/);
});
