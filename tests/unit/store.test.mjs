import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownPeople } from '../../app/store.js';

const ME = { pubkey: '1'.repeat(64), display_name: '自分' };
const FRIEND = { pubkey: '2'.repeat(64), display_name: '友人' };
const MEMBER = { pubkey: '3'.repeat(64), display_name: 'リストだけ' };

test('人を公開鍵で引ける：自分・連絡先・リストの中の人。同じ人は一度だけ、先の情報が残る', () => {
  const index = knownPeople({
    me: ME,
    contacts: [FRIEND],
    people: [{ pubkey: FRIEND.pubkey }, MEMBER],
  });
  assert.equal(index.size, 3);
  assert.equal(index.get(ME.pubkey), ME);
  assert.equal(index.get(FRIEND.pubkey), FRIEND);
  assert.equal(index.get(MEMBER.pubkey), MEMBER);
  assert.equal(index.get('4'.repeat(64)), undefined);
});

test('自分がまだいないときも、連絡先だけで引ける', () => {
  const index = knownPeople({ me: null, contacts: [FRIEND], people: [] });
  assert.equal(index.get(FRIEND.pubkey), FRIEND);
});
