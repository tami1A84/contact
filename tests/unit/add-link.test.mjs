// 追加のリンク（app/add-link.js）：リンクの形、覚える・取り出す（取り出したら覚えていない）。
// 保存先の sessionStorage は、ここでは代わりを置く（node には無い）。
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { npubFromHex } from '../../app/bech32.js';
import { addLinkFor, rememberPendingAdd, takePendingAdd } from '../../app/add-link.js';

const PUBKEY = 'ab'.repeat(32);
const NPUB = npubFromHex(PUBKEY);

const saved = new Map();
const fakeSessionStorage = {
  getItem: (key) => (saved.has(key) ? saved.get(key) : null),
  setItem: (key, value) => saved.set(key, String(value)),
  removeItem: (key) => saved.delete(key),
};

beforeEach(() => {
  saved.clear();
  globalThis.sessionStorage = fakeSessionStorage;
});

afterEach(() => {
  delete globalThis.sessionStorage;
});

test('追加のリンクは、本番のドメインの #/add/<Nostr ID>', () => {
  assert.equal(addLinkFor(NPUB), `https://www.ncontacts.xyz/#/add/${NPUB}`);
});

test('覚えたものは、一度だけ取り出せる（取り出したあとは、覚えていない）', () => {
  rememberPendingAdd(NPUB);
  assert.equal(takePendingAdd(), NPUB);
  assert.equal(takePendingAdd(), null);
});

test('Nostr ID として読めないものは覚えない。覚えていたものも消す', () => {
  rememberPendingAdd(NPUB);
  rememberPendingAdd('npub1broken');
  assert.equal(takePendingAdd(), null);
});

test('公開鍵（16進数）や nostr: の付いた Nostr ID も、読めるので覚えられる', () => {
  rememberPendingAdd(PUBKEY);
  assert.equal(takePendingAdd(), PUBKEY);
  rememberPendingAdd(`nostr:${NPUB}`);
  assert.equal(takePendingAdd(), `nostr:${NPUB}`);
});

test('保存できないときは、覚えられないだけで、例外を外に出さない', () => {
  const denied = () => {
    throw new DOMException('denied', 'SecurityError');
  };
  globalThis.sessionStorage = { getItem: denied, setItem: denied, removeItem: denied };
  assert.doesNotThrow(() => rememberPendingAdd(NPUB));
  assert.equal(takePendingAdd(), null);
});
