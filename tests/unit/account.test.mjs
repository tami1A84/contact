import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAccount } from '../../app/account.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x33);
const FRIEND = keyFromSeed(0x44);
const STRANGER = keyFromSeed(0x55);
const MEMBER = keyFromSeed(0x66); // リストの中にいるが、連絡先ではない人
const ROUTE = async () => ({ source: 'indexer', read: ['wss://r.example.test'], write: [] });

// 読み込みの代わり。頼まれた種類と作者に合うものを返す（種類と作者の条件は、実際のリレーと同じ）
function fakeRelay(events, { reached = 1 } = {}) {
  const calls = [];
  const query = async (relays, filters) => {
    calls.push({ relays, filters });
    const matched = events.filter((event) =>
      filters.some(
        (filter) =>
          (!filter.kinds || filter.kinds.includes(event.kind)) && (!filter.authors || filter.authors.includes(event.pubkey)),
      ),
    );
    return { events: matched, reached };
  };
  return { query, calls };
}

test('読み込み：自分のプロフィール・連絡先（プロフィールがあるなし）・リストを一つにまとめる', async () => {
  const events = [
    signed(OWNER.sk, { kind: 0, content: JSON.stringify({ name: 'オーナー' }) }),
    signed(OWNER.sk, { kind: 3, created_at: 2, tags: [['p', FRIEND.pubkey], ['p', STRANGER.pubkey]] }),
    signed(OWNER.sk, { kind: 30000, tags: [['d', 'devs'], ['title', '開発者'], ['p', FRIEND.pubkey]] }),
    signed(FRIEND.sk, { kind: 0, content: JSON.stringify({ display_name: '友人' }) }),
  ];
  const { query, calls } = fakeRelay(events);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query });
  assert.equal(result.ok, true);
  assert.equal(result.source, 'indexer');
  assert.equal(result.me.name, 'オーナー');
  assert.deepEqual(result.contacts, [{ pubkey: FRIEND.pubkey, display_name: '友人' }, { pubkey: STRANGER.pubkey }]);
  assert.equal(result.hasCard, true);
  assert.deepEqual(result.lists, [{ d: 'devs', title: '開発者', isPrivate: false, pubkeys: [FRIEND.pubkey] }]);
  assert.deepEqual(calls[0].filters, [
    { kinds: [0, 3, 30000], authors: [OWNER.pubkey], limit: 300 },
    { kinds: [5], authors: [OWNER.pubkey], limit: 300 },
  ]);
  for (const call of calls) {
    assert.ok(call.filters.every((filter) => filter.kinds.every((kind) => [0, 3, 5, 30000].includes(kind))));
  }
});

test('消したリスト（ご自身の kind:5 の依頼が、リストの時刻より新しい）は、一覧に出さない。リストを後から書き直したものは出す', async () => {
  const deleted = signed(OWNER.sk, { kind: 30000, created_at: 100, tags: [['d', 'gone'], ['title', '消す']] });
  const kept = signed(OWNER.sk, { kind: 30000, created_at: 100, tags: [['d', 'kept'], ['title', '残す']] });
  const rewritten = signed(OWNER.sk, { kind: 30000, created_at: 300, tags: [['d', 'again'], ['title', '書き直し']] });
  const removal = signed(OWNER.sk, { kind: 5, created_at: 200, tags: [['a', `30000:${OWNER.pubkey}:gone`], ['k', '30000']] });
  const oldRemoval = signed(OWNER.sk, { kind: 5, created_at: 200, tags: [['a', `30000:${OWNER.pubkey}:again`]] });
  // ほかの人の依頼は、効かない（自分のリストを消せるのは、自分だけ）
  const foreign = signed(FRIEND.sk, { kind: 5, created_at: 200, tags: [['a', `30000:${OWNER.pubkey}:kept`]] });
  const { query } = fakeRelay([deleted, kept, rewritten, removal, oldRemoval, foreign]);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query });
  assert.deepEqual(
    result.lists.map((list) => list.d).sort(),
    ['again', 'kept'],
  );
});

test('リストの中の人は、連絡先でなくても名前を読み、people に入る（contacts には入らない）', async () => {
  const events = [
    signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] }),
    signed(OWNER.sk, { kind: 30000, tags: [['d', 'devs'], ['title', '開発者'], ['p', FRIEND.pubkey], ['p', MEMBER.pubkey]] }),
    signed(MEMBER.sk, { kind: 0, content: JSON.stringify({ display_name: 'リストだけ' }) }),
  ];
  const { query } = fakeRelay(events);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query });
  assert.deepEqual(result.contacts, [{ pubkey: FRIEND.pubkey }]);
  assert.deepEqual(result.people, [{ pubkey: FRIEND.pubkey }, { pubkey: MEMBER.pubkey, display_name: 'リストだけ' }]);
});

test('どのリレーからも返事がなければ、ok は false（読めなかった）', async () => {
  const { query } = fakeRelay([], { reached: 0 });
  assert.equal((await loadAccount(OWNER.pubkey, { relays: ROUTE, query })).ok, false);
});

test('連絡先が100人を超えたら、プロフィールの問い合わせを100人ずつに分ける', async () => {
  const people = Array.from({ length: 250 }, (_, i) => String(i + 1).padStart(64, '0'));
  const ownList = signed(OWNER.sk, { kind: 3, tags: people.map((key) => ['p', key]) });
  const { query, calls } = fakeRelay([ownList]);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query });
  assert.equal(result.contacts.length, 250);
  const batches = calls.slice(1).map((call) => call.filters[0].authors.length);
  assert.deepEqual(batches, [100, 100, 50]);
});

test('リスト・連絡先が無い新しい人は、自分の公開鍵だけで ok になる', async () => {
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query: async () => ({ events: [], reached: 1 }) });
  assert.deepEqual(result, {
    ok: true,
    source: 'indexer',
    me: { pubkey: OWNER.pubkey },
    hasCard: false,
    contacts: [],
    people: [],
    lists: [],
  });
});

test('自分の情報は、読み先と書き先の両方から読む（書いたものは書き先にだけ届くことがあるため）', async () => {
  const split = async () => ({ source: 'indexer', read: ['wss://r.example.test/'], write: ['wss://w.example.test/'] });
  const { query, calls } = fakeRelay([signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] })]);
  const result = await loadAccount(OWNER.pubkey, { relays: split, query });
  assert.deepEqual(result.contacts, [{ pubkey: FRIEND.pubkey }]);
  assert.deepEqual(calls[0].relays, ['wss://r.example.test/', 'wss://w.example.test/']);
});
