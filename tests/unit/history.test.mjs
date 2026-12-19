import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goBack, settle, startHistory } from '../../app/history.js';

// ブラウザの代わりに、場所と履歴を置く（history.js が使うところだけ）
function fakeBrowser(hash) {
  const env = { hash, state: null, backs: 0 };
  globalThis.location = {
    get hash() {
      return env.hash;
    },
    replace(next) {
      env.hash = next;
    },
  };
  globalThis.history = {
    get state() {
      return env.state;
    },
    replaceState(state) {
      env.state = state;
    },
    back() {
      env.backs += 1;
    },
  };
  return env;
}

// リンクなどで新しい画面へ進む（新しい項目になる）
function navigateTo(env, hash) {
  env.hash = hash;
  env.state = null;
}

// 履歴を戻る（ブラウザが、戻る先の項目の印を付けたまま場所を変える）
function traverseTo(env, hash, state) {
  env.hash = hash;
  env.state = state;
}

test('ブラウザの戻る（左スワイプ）は、画面の切り替えに動きを重ねない', () => {
  const env = fakeBrowser('#/lists');
  startHistory();
  navigateTo(env, '#/contacts');
  assert.deepEqual(settle(), { direction: 'forward', animate: true });
  navigateTo(env, '#/me');
  assert.deepEqual(settle(), { direction: 'forward', animate: true });
  traverseTo(env, '#/contacts', { i: 1, from: '#/lists' });
  assert.deepEqual(settle(), { direction: 'back', animate: false });
});

test('戻るボタンで動かしたときは動きを重ね、そのあとの左スワイプは重ねない', () => {
  const env = fakeBrowser('#/lists');
  startHistory();
  navigateTo(env, '#/contacts');
  settle();
  navigateTo(env, '#/me');
  settle();
  goBack('#/contacts');
  assert.equal(env.backs, 1, '戻るボタンは、一つ前が浅いときは履歴を戻る');
  traverseTo(env, '#/contacts', { i: 1, from: '#/lists' });
  assert.deepEqual(settle(), { direction: 'back', animate: true });

  navigateTo(env, '#/p/x');
  settle();
  traverseTo(env, '#/contacts', { i: 1, from: '#/lists' });
  assert.deepEqual(settle(), { direction: 'back', animate: false });
});

test('直接開いた画面の戻るは、履歴を増やさずに置き換えて、動きを重ねる', () => {
  const env = fakeBrowser('#/me');
  startHistory();
  goBack('#/contacts');
  assert.equal(env.backs, 0);
  assert.equal(env.hash, '#/contacts');
  assert.deepEqual(settle(), { direction: 'back', animate: true });
});
