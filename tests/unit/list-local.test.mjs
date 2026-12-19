import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyLocalLists, moveInOrder, readLocalLists, rememberDeletedList, reorderPublicLists } from '../../app/list-local.js';
import { getState, setState } from '../../app/store.js';

const ME = 'a'.repeat(64);
const KEY = `contacts.lists.${ME}`;

// localStorage の代わり（保存と読み出しだけ）
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    data,
  };
}

const list = (d, title = d) => ({ d, title, isPrivate: false, pubkeys: [] });

test('並べ替え：保存した順番に並べ、消したものは外す。順番に無いもの（新しく作ったものなど）は、後ろに、もとの順で', () => {
  const lists = [list('a'), list('b'), list('c'), list('new1'), list('new2')];
  const shown = applyLocalLists(lists, { order: ['c', 'a', 'gone'], deleted: ['b'] });
  assert.deepEqual(
    shown.map((l) => l.d),
    ['c', 'a', 'new1', 'new2'],
  );
});

test('並べ替え：保存がなければ、もとの順のまま', () => {
  const lists = [list('x'), list('y')];
  assert.deepEqual(applyLocalLists(lists, {}).map((l) => l.d), ['x', 'y']);
  assert.deepEqual(applyLocalLists(lists).map((l) => l.d), ['x', 'y']);
});

test('順番の入れ替え：from の行を to へ動かす。動かさないときは、同じ配列を返す', () => {
  const order = ['a', 'b', 'c'];
  assert.deepEqual(moveInOrder(order, 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveInOrder(order, 2, 0), ['c', 'a', 'b']);
  assert.equal(moveInOrder(order, 1, 1), order);
  assert.equal(moveInOrder(order, -1, 1), order);
  assert.equal(moveInOrder(order, 0, 3), order);
  assert.equal(order.join(), 'a,b,c');
});

test('端末の記録：鍵ごとに分け、壊れているものは空として扱う', () => {
  const storage = memoryStorage({ [KEY]: '{not json' });
  assert.deepEqual(readLocalLists(ME, storage), { order: [], deleted: [] });
  storage.setItem(KEY, JSON.stringify({ order: ['a', 3, '', 'b'], deleted: 'x' }));
  assert.deepEqual(readLocalLists(ME, storage), { order: ['a', 'b'], deleted: [] });
  assert.deepEqual(readLocalLists('b'.repeat(64), storage), { order: [], deleted: [] });
});

test('消したリストを覚える：同じ d は一度だけ残し、並べ替えの順番からも外す', () => {
  const storage = memoryStorage({ [KEY]: JSON.stringify({ order: ['a', 'b'], deleted: [] }) });
  rememberDeletedList(ME, 'a', storage);
  rememberDeletedList(ME, 'a', storage);
  assert.deepEqual(readLocalLists(ME, storage), { order: ['b'], deleted: ['a'] });
});

test('保存できない環境でも、例外にならない（読みは空、覚えるのは何もしない）', () => {
  const broken = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('full');
    },
  };
  assert.deepEqual(readLocalLists(ME, broken), { order: [], deleted: [] });
  assert.doesNotThrow(() => rememberDeletedList(ME, 'a', broken));
});

test('並べ替えの操作：画面の順番を端末に保存し、画面の状態にもすぐ反映する（ほかの人の一覧は、変えない）', () => {
  const storage = memoryStorage();
  setState({ me: { pubkey: ME }, lists: [list('a'), list('b', 'B'), list('c')] });
  reorderPublicLists(0, 2, storage);
  assert.deepEqual(
    getState().lists.map((l) => l.d),
    ['b', 'c', 'a'],
  );
  assert.deepEqual(JSON.parse(storage.data.get(KEY)), { order: ['b', 'c', 'a'], deleted: [] });

  // 範囲の外や、動かさないときは、何もしない
  reorderPublicLists(1, 1, storage);
  reorderPublicLists(0, 9, storage);
  assert.deepEqual(
    getState().lists.map((l) => l.d),
    ['b', 'c', 'a'],
  );
});

test('並べ替えの操作：「自分だけ」のリストは順番の対象にしない（画面に出さないものは動かさない）', () => {
  const storage = memoryStorage();
  const secret = { d: 'secret', title: '自分だけ', isPrivate: true, pubkeys: null };
  setState({ me: { pubkey: ME }, lists: [list('a'), secret, list('b')] });
  reorderPublicLists(0, 1, storage);
  assert.deepEqual(JSON.parse(storage.data.get(KEY)).order, ['b', 'a']);
  assert.deepEqual(
    getState().lists.map((l) => l.d),
    ['b', 'a', 'secret'],
  );
});
