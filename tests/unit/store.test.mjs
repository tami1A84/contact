import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownPeople, mayLoadPicture, shownPeople } from '../../app/store.js';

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

// 写真：読み込んでよいのは、自分と、連絡先（kind:3）の人だけ（foundation.family）
test('写真：自分と連絡先の人だけ読み込み、リストにだけいる人は読み込まない', () => {
  const state = { me: ME, contacts: [FRIEND], people: [FRIEND, MEMBER] };
  assert.equal(mayLoadPicture(state, ME.pubkey), true);
  assert.equal(mayLoadPicture(state, FRIEND.pubkey), true);
  assert.equal(mayLoadPicture(state, MEMBER.pubkey), false);
  assert.equal(mayLoadPicture({ me: null, contacts: [] }, MEMBER.pubkey), false);
});

test('ブロックした人は、一覧に出す人から外す。カードで引くときは残る', () => {
  const state = { me: ME, contacts: [FRIEND, MEMBER], people: [], blocked: new Set([MEMBER.pubkey]) };
  assert.deepEqual(shownPeople(state, state.contacts), [FRIEND]);
  assert.equal(knownPeople(state).get(MEMBER.pubkey), MEMBER);
});
