import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCache, writeCache } from '../../app/cache.js';
import { getState, setState } from '../../app/store.js';
import { showCachedAccount, syncAccount } from '../../app/sync.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x33);
const OTHER = keyFromSeed(0x34);
const FRIEND = keyFromSeed(0x44);
const STRANGER = keyFromSeed(0x55);
const ROUTE = async () => ({ source: 'indexer', read: ['wss://r.example.test'], write: [] });

// IndexedDB の代わり（読み・書き・消すだけ。非同期）
function memoryStore() {
  const data = new Map();
  return {
    get: async (key) => data.get(key),
    put: async (key, value) => void data.set(key, value),
    remove: async (key) => void data.delete(key),
    data,
  };
}

// 読み込みの代わり（種類と作者の条件は、実際のリレーと同じ）
function fakeRelay(events, { reached = 1 } = {}) {
  const query = async (relays, filters) => {
    const matched = events.filter((event) =>
      filters.some(
        (filter) =>
          (!filter.kinds || filter.kinds.includes(event.kind)) && (!filter.authors || filter.authors.includes(event.pubkey)),
      ),
    );
    return { events: matched, reached };
  };
  return { query };
}

function signIn(pubkey) {
  setState({ me: { pubkey, name: '' }, cardOf: null, contacts: [], people: [], lists: [], sync: { status: 'idle' } });
}

const FRIEND_PROFILE = signed(FRIEND.sk, { kind: 0, content: JSON.stringify({ display_name: 'Alice' }) });

test('保存していた連絡先を、リレーの返事を待たずに出す（状態は cached）', async () => {
  const store = memoryStore();
  const own = [
    signed(OWNER.sk, { kind: 0, content: JSON.stringify({ name: 'オーナー' }) }),
    signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] }),
  ];
  await writeCache(OWNER.pubkey, { own, profiles: [FRIEND_PROFILE] }, store);
  signIn(OWNER.pubkey);

  assert.equal(await showCachedAccount(OWNER.pubkey, { store }), true);
  assert.deepEqual(getState().contacts, [{ pubkey: FRIEND.pubkey, display_name: 'Alice' }]);
  assert.equal(getState().cardOf, OWNER.pubkey);
  assert.deepEqual(getState().sync, { status: 'cached' });
});

test('ほかの人の保存は出さない（今の人と鍵が違えば、何もしない）', async () => {
  const store = memoryStore();
  await writeCache(OTHER.pubkey, { own: [signed(OTHER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] })], profiles: [] }, store);
  signIn(OWNER.pubkey);
  assert.equal(await showCachedAccount(OWNER.pubkey, { store }), false);
  assert.equal(await showCachedAccount(OTHER.pubkey, { store }), false); // 今の人は OWNER なので、OTHER の保存は出さない
  assert.deepEqual(getState().contacts, []);
  assert.equal(getState().sync.status, 'idle');
});

test('保存の読み出しが時間内に終わらなければ、保存なしで進む（一覧は空のまま）', async () => {
  const store = { get: () => new Promise(() => {}) };
  signIn(OWNER.pubkey);
  assert.equal(await showCachedAccount(OWNER.pubkey, { store, timeoutMs: 20 }), false);
  assert.deepEqual(getState().contacts, []);
  assert.equal(getState().sync.status, 'idle');
});

test('読み直しが始まった・済んだあとは、保存を出さない（新しい結果を古い保存で戻さない）', async () => {
  const store = memoryStore();
  await writeCache(OWNER.pubkey, { own: [signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] })], profiles: [] }, store);
  signIn(OWNER.pubkey);
  setState({ sync: { status: 'done' } });
  assert.equal(await showCachedAccount(OWNER.pubkey, { store }), false);
  assert.deepEqual(getState().contacts, []);
});

test('読めたら、画面を置き換え、保存も新しくする', async () => {
  const store = memoryStore();
  await writeCache(
    OWNER.pubkey,
    { own: [signed(OWNER.sk, { kind: 3, created_at: 500, tags: [['p', FRIEND.pubkey]] })], profiles: [FRIEND_PROFILE] },
    store,
  );
  signIn(OWNER.pubkey);
  await showCachedAccount(OWNER.pubkey, { store });

  const newer = signed(OWNER.sk, { kind: 3, created_at: 600, tags: [['p', STRANGER.pubkey]] });
  const bob = signed(STRANGER.sk, { kind: 0, content: JSON.stringify({ display_name: 'Bob' }) });
  await syncAccount({ relays: ROUTE, query: fakeRelay([newer, bob]).query, store });

  assert.equal(getState().sync.status, 'done');
  assert.deepEqual(getState().contacts, [{ pubkey: STRANGER.pubkey, display_name: 'Bob' }]);
  const saved = await readCache(OWNER.pubkey, store);
  assert.deepEqual(
    saved.own.filter((event) => event.kind === 3).map((event) => event.id),
    [newer.id],
  );
  // 削除した人の名前は、保存からも外れる（いまの連絡先とリストの中の人だけ残す）
  assert.deepEqual(
    saved.profiles.map((event) => event.pubkey),
    [STRANGER.pubkey],
  );
});

test('読めなかったら、保存していたものを出したまま、状態は error。保存は書き換えない', async () => {
  const store = memoryStore();
  await writeCache(
    OWNER.pubkey,
    { own: [signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] })], profiles: [FRIEND_PROFILE] },
    store,
  );
  signIn(OWNER.pubkey);
  await showCachedAccount(OWNER.pubkey, { store });
  const before = store.data.get(OWNER.pubkey);

  await syncAccount({ relays: ROUTE, query: fakeRelay([], { reached: 0 }).query, store });

  assert.equal(getState().sync.status, 'error');
  assert.deepEqual(getState().contacts, [{ pubkey: FRIEND.pubkey, display_name: 'Alice' }]);
  assert.equal(store.data.get(OWNER.pubkey), before);
});

test('保存がまだ無い人が読めたら、読んだものをそのまま保存する', async () => {
  const store = memoryStore();
  signIn(OWNER.pubkey);
  const contacts = signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] });
  await syncAccount({ relays: ROUTE, query: fakeRelay([contacts, FRIEND_PROFILE]).query, store });
  assert.equal(getState().sync.status, 'done');
  const saved = await readCache(OWNER.pubkey, store);
  assert.deepEqual(saved.own.map((event) => event.id), [contacts.id]);
  assert.deepEqual(saved.profiles.map((event) => event.id), [FRIEND_PROFILE.id]);
});
