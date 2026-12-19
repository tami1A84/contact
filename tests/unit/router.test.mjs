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
