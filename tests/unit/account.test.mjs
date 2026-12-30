import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assembleAccount, loadAccount, mergeAccountEvents } from '../../app/account.js';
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
    { kinds: [0, 3, 30000, 10000], authors: [OWNER.pubkey], limit: 300 },
    { kinds: [5], authors: [OWNER.pubkey], limit: 300 },
  ]);
  for (const call of calls) {
    assert.ok(call.filters.every((filter) => filter.kinds.every((kind) => [0, 3, 5, 10000, 30000].includes(kind))));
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
    events: { own: [], profiles: [], places: [] },
    blocks: [],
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
  assert.deepEqual(calls[0].relays, ['wss://r.example.test/', 'wss://w.example.test/', 'wss://yabu.me/']);
});

test('書き先の yabu.me に届いた連絡先は、ご自身のリレーが受け付けなくても読む（一覧に残る。issue #24）', async () => {
  const split = async () => ({ source: 'indexer', read: ['wss://r.example.test/'], write: ['wss://w.example.test/'] });
  // 新しい連絡先は yabu.me にだけある（ご自身の書き込み用リレーは受け付けなかった）。ほかのリレーには古い一覧しかない
  const fresh = signed(OWNER.sk, { kind: 3, created_at: 2000, tags: [['p', FRIEND.pubkey]] });
  const stale = signed(OWNER.sk, { kind: 3, created_at: 1000, tags: [] });
  const query = async (relays) => ({ events: relays.includes('wss://yabu.me/') ? [fresh] : [stale], reached: 1 });
  const result = await loadAccount(OWNER.pubkey, { relays: split, query });
  assert.deepEqual(result.contacts, [{ pubkey: FRIEND.pubkey }]);
});

test('保存していた連絡先と読んだものを合わせ、新しい方を残す（読めなかった古い分で戻さない）', async () => {
  const saved = signed(OWNER.sk, { kind: 3, created_at: 500, tags: [['p', FRIEND.pubkey]] });
  const staleOnRelay = signed(OWNER.sk, { kind: 3, created_at: 400, tags: [['p', STRANGER.pubkey]] });
  const { query } = fakeRelay([staleOnRelay]);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query, cached: { own: [saved], profiles: [] } });
  assert.deepEqual(result.contacts, [{ pubkey: FRIEND.pubkey }]);
  assert.deepEqual(
    result.events.own.filter((event) => event.kind === 3).map((event) => event.id),
    [saved.id],
  );
});

test('保存していた連絡先より新しいものが読めたら、置き換える（削除した人は、もう出ない）', async () => {
  const saved = signed(OWNER.sk, { kind: 3, created_at: 500, tags: [['p', FRIEND.pubkey]] });
  const newer = signed(OWNER.sk, { kind: 3, created_at: 600, tags: [['p', STRANGER.pubkey]] });
  const { query } = fakeRelay([newer]);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query, cached: { own: [saved], profiles: [] } });
  assert.deepEqual(result.contacts, [{ pubkey: STRANGER.pubkey }]);
});

test('保存していた消す依頼は残し、消したリストは、読めなかったときでも保存していたものからも出さない', async () => {
  const list = signed(OWNER.sk, { kind: 30000, created_at: 100, tags: [['d', 'gone'], ['title', '消す']] });
  const removal = signed(OWNER.sk, { kind: 5, created_at: 200, tags: [['a', `30000:${OWNER.pubkey}:gone`]] });
  const { query } = fakeRelay([]);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query, cached: { own: [list, removal], profiles: [] } });
  assert.deepEqual(result.lists, []);
  assert.ok(result.events.own.some((event) => event.id === removal.id));
});

test('プロフィールは、いまの連絡先とリストの中の人だけを残す。読めなかった人の名前は、保存していたもので補う', async () => {
  const contacts = signed(OWNER.sk, { kind: 3, created_at: 600, tags: [['p', FRIEND.pubkey]] });
  const savedProfiles = [
    signed(FRIEND.sk, { kind: 0, content: JSON.stringify({ display_name: '友人' }) }),
    signed(STRANGER.sk, { kind: 0, content: JSON.stringify({ display_name: 'もう連絡先にない人' }) }),
  ];
  const { query } = fakeRelay([contacts]);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query, cached: { own: [], profiles: savedProfiles } });
  assert.deepEqual(result.events.profiles.map((event) => event.pubkey), [FRIEND.pubkey]);
  assert.deepEqual(result.contacts, [{ pubkey: FRIEND.pubkey, display_name: '友人' }]);
});

test('保存していたものに、ほかの人が作った自分の情報が混ざっていても使わない', async () => {
  const foreign = signed(FRIEND.sk, { kind: 3, created_at: 900, tags: [['p', STRANGER.pubkey]] });
  const { query } = fakeRelay([]);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query, cached: { own: [foreign], profiles: [] } });
  assert.deepEqual(result.contacts, []);
});

test('同じ置き換えの鍵（d）のリストは、新しい1件だけ残す。消す依頼は、すべて残す', () => {
  const old = signed(OWNER.sk, { kind: 30000, created_at: 100, tags: [['d', 'a'], ['title', '古い']] });
  const newer = signed(OWNER.sk, { kind: 30000, created_at: 200, tags: [['d', 'a'], ['title', '新しい']] });
  const other = signed(OWNER.sk, { kind: 30000, created_at: 150, tags: [['d', 'b']] });
  const removal1 = signed(OWNER.sk, { kind: 5, created_at: 120, tags: [['a', `30000:${OWNER.pubkey}:zzz`]] });
  const removal2 = signed(OWNER.sk, { kind: 5, created_at: 130, tags: [['a', `30000:${OWNER.pubkey}:yyy`]] });
  const merged = mergeAccountEvents(
    OWNER.pubkey,
    { own: [old, other, removal1], profiles: [] },
    { own: [newer, removal2], profiles: [] },
  );
  assert.deepEqual(merged.own.map((event) => event.id).sort(), [newer.id, other.id, removal1.id, removal2.id].sort());
});

test('保存したもの（events）から作った画面は、読んだときの画面と同じになる（読み直さなくても、同じ形）', async () => {
  const events = [
    signed(OWNER.sk, { kind: 0, content: JSON.stringify({ name: 'オーナー' }) }),
    signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] }),
    signed(OWNER.sk, { kind: 30000, tags: [['d', 'devs'], ['title', '開発者'], ['p', FRIEND.pubkey], ['p', MEMBER.pubkey]] }),
    signed(FRIEND.sk, { kind: 0, content: JSON.stringify({ display_name: '友人' }) }),
    signed(MEMBER.sk, { kind: 0, content: JSON.stringify({ display_name: 'リストだけ' }) }),
  ];
  const { query } = fakeRelay(events);
  const { ok, source, events: saved, blocks, ...view } = await loadAccount(OWNER.pubkey, { relays: ROUTE, query });
  assert.equal(ok, true);
  assert.deepEqual(blocks, []);
  assert.deepEqual(assembleAccount(OWNER.pubkey, saved), view);
});

test('ブロックの一覧（kind:10000）は blocks で返し、連絡先の保存には入れない', async () => {
  const list = signed(OWNER.sk, { kind: 10000, content: 'sealed', tags: [['p', FRIEND.pubkey]] });
  const { query } = fakeRelay([list, signed(FRIEND.sk, { kind: 10000, tags: [] })]);
  const result = await loadAccount(OWNER.pubkey, { relays: ROUTE, query });
  assert.deepEqual(result.blocks.map((event) => event.id), [list.id]);
  assert.deepEqual(result.events.own, []);
});
