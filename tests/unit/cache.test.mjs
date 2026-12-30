import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forgetCache, MAX_CHARS, readCache, writeCache } from '../../app/cache.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x33);
const OTHER = keyFromSeed(0x34);
const FRIEND = keyFromSeed(0x44);

// IndexedDB の代わり（読み・書き・消すだけ。非同期）。data の中身は、テストが直接見る・壊す
function memoryStore() {
  const data = new Map();
  return {
    get: async (key) => data.get(key),
    put: async (key, value) => void data.set(key, value),
    remove: async (key) => void data.delete(key),
    data,
  };
}

test('保存したものは、同じ鍵で読み直すと同じ中身になる', async () => {
  const store = memoryStore();
  const own = [
    signed(OWNER.sk, { kind: 0, content: JSON.stringify({ name: 'オーナー' }) }),
    signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] }),
  ];
  const profiles = [signed(FRIEND.sk, { kind: 0, content: JSON.stringify({ display_name: '友人' }) })];
  const places = [{ url: 'wss://r.example.test/', at: 5, full: 6, authors: [FRIEND.pubkey] }];
  assert.equal(await writeCache(OWNER.pubkey, { own, profiles, places }, store), true);
  assert.deepEqual(await readCache(OWNER.pubkey, store), { own, profiles, places });
});

test('鍵ごとに分ける：ほかの鍵の記録は読めず、保存先も鍵ごとに分かれる', async () => {
  const store = memoryStore();
  await writeCache(OWNER.pubkey, { own: [signed(OWNER.sk, { kind: 3 })], profiles: [] }, store);
  assert.equal(await readCache(OTHER.pubkey, store), null);
  assert.deepEqual([...store.data.keys()], [OWNER.pubkey]);
  // 別の鍵の記録を、ほかの鍵の場所へ写されても、鍵が合わないので読まない
  store.data.set(OTHER.pubkey, store.data.get(OWNER.pubkey));
  assert.equal(await readCache(OTHER.pubkey, store), null);
});

test('壊れたもの（JSON でない・版が違う・鍵が違う・文字列でない）は、読まない（null。例外にしない）', async () => {
  const store = memoryStore();
  const broken = [
    '{not json',
    'null',
    '[]',
    JSON.stringify({ v: 2, pubkey: OWNER.pubkey, own: [], profiles: [] }),
    JSON.stringify({ v: 1, pubkey: OTHER.pubkey, own: [], profiles: [] }),
    { v: 1, pubkey: OWNER.pubkey, own: [], profiles: [] },
  ];
  for (const raw of broken) {
    store.data.set(OWNER.pubkey, raw);
    assert.equal(await readCache(OWNER.pubkey, store), null, JSON.stringify(raw));
  }
  // 形だけ違う配列は、空として扱う（読めたことにはなるが、中身は何も出ない）
  store.data.set(OWNER.pubkey, JSON.stringify({ v: 1, pubkey: OWNER.pubkey, own: 'x', profiles: null }));
  assert.deepEqual(await readCache(OWNER.pubkey, store), { own: [], profiles: [], places: [] });
});

test('読むときに、形か id が合わないイベントは捨てる（ほかのものは使う）', async () => {
  const store = memoryStore();
  const good = signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] });
  const tampered = { ...signed(OWNER.sk, { kind: 3, tags: [['p', OTHER.pubkey]] }), content: 'すり替え' };
  await writeCache(OWNER.pubkey, { own: [tampered, good], profiles: [] }, store);
  assert.deepEqual((await readCache(OWNER.pubkey, store)).own, [good]);
});

test('署名だけ合わないものは、読むときには通す（署名は保存する前に確かめてある。読むたびには確かめない）', async () => {
  const store = memoryStore();
  const badSig = { ...signed(OWNER.sk, { kind: 3 }), sig: '00'.repeat(64) };
  await writeCache(OWNER.pubkey, { own: [badSig], profiles: [] }, store);
  assert.deepEqual((await readCache(OWNER.pubkey, store)).own, [badSig]);
});

test('保存できないとき（保存先が失敗・無い・読めない）は、例外にせず、false か null を返す', async () => {
  const failing = {
    get: async () => {
      throw new Error('InvalidStateError');
    },
    put: async () => {
      throw new Error('QuotaExceededError');
    },
    remove: async () => {
      throw new Error('AbortError');
    },
  };
  assert.equal(await writeCache(OWNER.pubkey, { own: [], profiles: [] }, failing), false);
  assert.equal(await readCache(OWNER.pubkey, failing), null);
  await assert.doesNotReject(forgetCache(OWNER.pubkey, failing));
  assert.equal(await writeCache(OWNER.pubkey, { own: [], profiles: [] }, null), false);
  assert.equal(await readCache(OWNER.pubkey, null), null);
});

test('大きすぎるときは、プロフィールを後ろから減らして保存する。自分の情報と連絡先の一覧は残す', async () => {
  const store = memoryStore();
  const own = [signed(OWNER.sk, { kind: 3, tags: [['p', FRIEND.pubkey]] })];
  const profiles = Array.from({ length: 150 }, (_, i) =>
    signed(keyFromSeed(i + 1).sk, { kind: 0, content: JSON.stringify({ about: 'x'.repeat(16000) }) }),
  );
  assert.equal(await writeCache(OWNER.pubkey, { own, profiles }, store), true);
  assert.ok(store.data.get(OWNER.pubkey).length <= MAX_CHARS);
  const read = await readCache(OWNER.pubkey, store);
  assert.deepEqual(read.own, own);
  assert.deepEqual(
    read.profiles.map((event) => event.id),
    profiles.slice(0, 75).map((event) => event.id),
  );
});

test('forgetCache は、その鍵の記録だけを消す', async () => {
  const store = memoryStore();
  await writeCache(OWNER.pubkey, { own: [], profiles: [] }, store);
  await writeCache(OTHER.pubkey, { own: [], profiles: [] }, store);
  await forgetCache(OWNER.pubkey, store);
  assert.equal(await readCache(OWNER.pubkey, store), null);
  assert.notEqual(await readCache(OTHER.pubkey, store), null);
});
