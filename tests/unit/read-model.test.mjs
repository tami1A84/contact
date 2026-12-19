import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContactList, parseLists, parseProfile } from '../../app/read-model.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const ALICE = keyFromSeed(0x11);
const BOB = keyFromSeed(0x22);

test('プロフィール：文字の項目だけ取り、制御文字を除き、知らない項目は捨てる', () => {
  const event = signed(ALICE.sk, {
    kind: 0,
    content: JSON.stringify({
      name: 'アリス',
      display_name: 'Alice\u0007Example',
      picture: 'https://example.invalid/a.png',
      website: 123,
      about: 'こんにちは\n元気です',
      extra: 'x',
    }),
  });
  const profile = parseProfile(event);
  assert.equal(profile.pubkey, ALICE.pubkey);
  assert.equal(profile.name, 'アリス');
  assert.equal(profile.display_name, 'Alice Example');
  assert.equal(profile.picture, 'https://example.invalid/a.png');
  assert.equal(profile.website, undefined);
  assert.equal(profile.about, 'こんにちは\n元気です');
  assert.equal(profile.extra, undefined);
});

test('プロフィールが壊れた JSON なら、公開鍵だけにする', () => {
  assert.deepEqual(parseProfile(signed(ALICE.sk, { kind: 0, content: '{壊れ' })), { pubkey: ALICE.pubkey });
});

test('連絡先：p タグの公開鍵だけ、大文字小文字を除いて重複をまとめ、順に取る', () => {
  const event = signed(ALICE.sk, {
    kind: 3,
    tags: [
      ['p', ALICE.pubkey],
      ['p', ALICE.pubkey.toUpperCase()],
      ['p', 'xyz'],
      ['e', BOB.pubkey],
      ['p', BOB.pubkey],
    ],
  });
  assert.deepEqual(parseContactList(event), [ALICE.pubkey, BOB.pubkey]);
});

test('リスト：d ごとに最新の1件。中身があるものは「自分だけ」で、人は読まない', () => {
  const events = [
    signed(ALICE.sk, { kind: 30000, created_at: 10, tags: [['d', 'devs'], ['title', '古い'], ['p', ALICE.pubkey]] }),
    signed(ALICE.sk, {
      kind: 30000,
      created_at: 20,
      tags: [['d', 'devs'], ['title', '開発者'], ['p', ALICE.pubkey], ['p', BOB.pubkey]],
    }),
    signed(ALICE.sk, { kind: 30000, created_at: 5, tags: [['d', 'family'], ['title', '家族']], content: 'AAAA暗号' }),
    signed(ALICE.sk, { kind: 30000, created_at: 6, tags: [['title', 'dなし']] }),
    signed(ALICE.sk, { kind: 3, created_at: 7, tags: [['p', BOB.pubkey]] }),
  ];
  const lists = parseLists(events);
  assert.equal(lists.length, 2);
  const devs = lists.find((list) => list.d === 'devs');
  assert.deepEqual(devs, { d: 'devs', title: '開発者', isPrivate: false, pubkeys: [ALICE.pubkey, BOB.pubkey] });
  const family = lists.find((list) => list.d === 'family');
  assert.deepEqual(family, { d: 'family', title: '家族', isPrivate: true, pubkeys: null });
});
