import assert from 'node:assert/strict';
import { test } from 'node:test';
import { directionBetween, isShallowerThan, parseRoute } from '../../app/router.js';

test('戻る先は、今の画面より浅いときだけ、履歴を戻ってよい', () => {
  assert.equal(isShallowerThan('#/contacts', '#/me'), true);
  assert.equal(isShallowerThan('#/lists', '#/contacts'), true);
  assert.equal(isShallowerThan('#/lists/devs', '#/p/npub1example'), true);
  assert.equal(isShallowerThan('#/me', '#/me/keys'), true);
  assert.equal(isShallowerThan('#/me', '#/contacts'), false);
  assert.equal(isShallowerThan('#/contacts', '#/contacts'), false);
  assert.equal(isShallowerThan(null, '#/me'), false);
  assert.equal(isShallowerThan('', '#/me'), false);
});

test('向きは、画面の深さで決まる', () => {
  assert.equal(directionBetween(parseRoute('#/lists'), parseRoute('#/contacts')), 'forward');
  assert.equal(directionBetween(parseRoute('#/me'), parseRoute('#/contacts')), 'back');
});

test('追加のリンク（#/add/<Nostr ID>）は、追加の画面を開く経路として読む', () => {
  assert.deepEqual(parseRoute('#/add/npub1example'), { name: 'add', npub: 'npub1example' });
  assert.deepEqual(parseRoute('#/add'), { name: 'notFound' });
  assert.deepEqual(parseRoute('#/add/npub1example/extra'), { name: 'notFound' });
});

test('マイカードの編集は、マイカードの下の画面（#/me/edit）。直接開いた経路も、この画面として読む', () => {
  assert.deepEqual(parseRoute('#/me/edit'), { name: 'profileEdit' });
  assert.deepEqual(parseRoute('#/me/keys'), { name: 'keys' });
  assert.equal(isShallowerThan('#/me', '#/me/edit'), true);
  assert.equal(isShallowerThan('#/me/edit', '#/me'), false);
});
