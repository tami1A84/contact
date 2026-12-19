import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTACTS_KIND, MAX_LIST_MEMBERS, planFollowWrite } from '../../app/list-write.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x31);
const OTHER = keyFromSeed(0x32);
const A = keyFromSeed(0x41).pubkey;
const B = keyFromSeed(0x42).pubkey;
const NOW = 1800000000;

// 送る直前に取り直した、自分の kind:3（署名つき）
function latestContacts(tags, { content = '', createdAt = NOW - 100 } = {}) {
  return signed(OWNER.sk, { kind: CONTACTS_KIND, created_at: createdAt, tags, content });
}

test('連絡先を1人足す：p タグを末尾に足し、ほかのタグと content は、そのまま残す', () => {
  const latest = latestContacts([['p', A, 'wss://hint.example.test', 'alice'], ['t', 'x']], {
    content: '{"wss://r.example.test":{"read":true,"write":true}}',
  });
  const plan = planFollowWrite({ latest, me: OWNER.pubkey, change: { add: B }, now: NOW });
  assert.equal(plan.ok, true);
  assert.equal(plan.changed, true);
  assert.equal(plan.template.kind, CONTACTS_KIND);
  assert.deepEqual(plan.template.tags, [['p', A, 'wss://hint.example.test', 'alice'], ['t', 'x'], ['p', B]]);
  assert.equal(plan.template.content, latest.content);
  assert.equal(plan.template.created_at, NOW);
});

test('最初の連絡先は、新しい kind:3 を作る（content は空）', () => {
  const plan = planFollowWrite({ latest: null, me: OWNER.pubkey, change: { add: A }, now: NOW });
  assert.deepEqual(plan, {
    ok: true,
    changed: true,
    template: { kind: CONTACTS_KIND, created_at: NOW, tags: [['p', A]], content: '' },
  });
});

test('新しい一覧では、外す相手を指定できない', () => {
  assert.equal(planFollowWrite({ latest: null, me: OWNER.pubkey, change: { remove: A }, now: NOW }).reason, 'nothing-to-remove');
});

test('すでに入っている人を足すのは、変わりなし（changed:false）', () => {
  const latest = latestContacts([['p', A]]);
  assert.deepEqual(planFollowWrite({ latest, me: OWNER.pubkey, change: { add: A }, now: NOW }), { ok: true, changed: false, template: {
    kind: CONTACTS_KIND,
    created_at: Math.max(NOW, latest.created_at + 1),
    tags: [['p', A]],
    content: '',
  } });
});

test('連絡先を外す（大文字の公開鍵でも一致する）。最後の1人は、確認なしでは止める', () => {
  const latest = latestContacts([['p', A.toUpperCase()]]);
  const stopped = planFollowWrite({ latest, me: OWNER.pubkey, change: { remove: A }, now: NOW });
  assert.deepEqual(stopped, { ok: false, reason: 'shrinks', before: 1, after: 0 });

  const confirmed = planFollowWrite({ latest, me: OWNER.pubkey, change: { remove: A }, now: NOW, confirmed: true });
  assert.equal(confirmed.ok, true);
  assert.deepEqual(confirmed.template.tags, []);
});

test('1人外しても、残りが1人以上あれば止めない（0人になるときだけ止める）', () => {
  const latest = latestContacts([['p', A], ['p', B], ['p', OTHER.pubkey]]);
  const oneDown = planFollowWrite({ latest, me: OWNER.pubkey, change: { remove: A }, now: NOW });
  assert.equal(oneDown.ok, true);
  assert.equal(oneDown.template.tags.length, 2);

  const twoLeft = latestContacts([['p', A], ['p', B]]);
  assert.equal(planFollowWrite({ latest: twoLeft, me: OWNER.pubkey, change: { remove: A }, now: NOW }).ok, true);
});

test('自分を連絡先に入れようとしたら self。ほかの作者の kind:3 は元にしない', () => {
  assert.equal(planFollowWrite({ latest: null, me: OWNER.pubkey, change: { add: OWNER.pubkey }, now: NOW }).reason, 'self');
  const stranger = signed(OTHER.sk, { kind: CONTACTS_KIND, created_at: NOW, tags: [['p', A]] });
  assert.equal(planFollowWrite({ latest: stranger, me: OWNER.pubkey, change: { add: B }, now: NOW }).reason, 'wrong-event');
});

test('変える中身がなければ、nothing-to-change。形の合わない公開鍵は、bad-key', () => {
  assert.equal(planFollowWrite({ latest: null, me: OWNER.pubkey, change: {}, now: NOW }).reason, 'nothing-to-change');
  assert.equal(planFollowWrite({ latest: null, me: OWNER.pubkey, change: { add: 'npub1xyz' }, now: NOW }).reason, 'bad-key');
  assert.equal(planFollowWrite({ latest: null, me: '', change: { add: B }, now: NOW }).reason, 'no-account');
});

test('5000人を超えると too-many', () => {
  const tags = Array.from({ length: MAX_LIST_MEMBERS }, (_, i) => ['p', i.toString(16).padStart(64, '0')]);
  const latest = latestContacts(tags);
  const plan = planFollowWrite({ latest, me: OWNER.pubkey, change: { add: B }, now: NOW });
  assert.equal(plan.reason, 'too-many');
  assert.equal(plan.after, MAX_LIST_MEMBERS + 1);
});
