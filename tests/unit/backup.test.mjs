import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBackup } from '../../app/backup.js';

const CREDENTIAL = 'ab'.repeat(32);
const KEY = { credentialId: CREDENTIAL, pubkey: '1'.repeat(64), salt: '6e6f7374722d70776b' };

test('同じパスキーのバックアップは、鍵情報として読める（IDの大文字・小文字は問わない）', () => {
  assert.deepEqual(parseBackup(JSON.stringify(KEY), CREDENTIAL.toUpperCase()), { keyInfo: KEY });
});

test('JSONとして読めないファイルは、形式の誤りにする', () => {
  assert.deepEqual(parseBackup('これはJSONではない', CREDENTIAL), { error: 'format' });
});

test('形の違うJSONは、形式の誤りにする（公開鍵が64桁の16進でないものを含む）', () => {
  assert.deepEqual(parseBackup(JSON.stringify({ hello: 'world' }), CREDENTIAL), { error: 'format' });
  assert.deepEqual(parseBackup(JSON.stringify({ ...KEY, pubkey: 'xyz' }), CREDENTIAL), { error: 'format' });
});

test('wrapped の形が壊れているものは、形式の誤りにする', () => {
  const broken = { ...KEY, wrapped: { v: 2, alg: 'nip44-v2', payload: 'x' } };
  assert.deepEqual(parseBackup(JSON.stringify(broken), CREDENTIAL), { error: 'format' });
});

test('別のパスキーのバックアップは、受け付けない', () => {
  assert.deepEqual(parseBackup(JSON.stringify(KEY), 'cd'.repeat(32)), { error: 'credential' });
});
