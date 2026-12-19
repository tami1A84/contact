import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRODUCTION_HOST, canCreatePasskey } from '../../app/origin.js';

test('本番のドメインと localhost では、パスキーを作ってよい', () => {
  assert.equal(canCreatePasskey(PRODUCTION_HOST), true);
  assert.equal(canCreatePasskey('localhost'), true);
});

test('プレビューのドメイン、IPアドレス、空の場所では作らない', () => {
  assert.equal(canCreatePasskey('contact-git-preview.vercel.app'), false);
  assert.equal(canCreatePasskey('192.168.1.27'), false);
  assert.equal(canCreatePasskey('127.0.0.1'), false);
  assert.equal(canCreatePasskey(''), false);
});
