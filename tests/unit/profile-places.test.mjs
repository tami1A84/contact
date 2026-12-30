// 名前と写真を、どこまで読んだか（profile-places.js）：開くたびに全員を読み直さず、変わった分だけを読む。読めていない分を飛ばさない
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadAccount } from '../../app/account.js';
import { FULL_EVERY_SECONDS, OVERLAP_SECONDS, packPlaces, placesAfter, unpackPlaces } from '../../app/profile-places.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const DAY = 86400;
const NOW = 1_700_000_000;
const A = 'wss://a.example.test/';
const B = 'wss://b.example.test/';
const OWNER = keyFromSeed(0x33);
const BOB = keyFromSeed(0x44);
const CAROL = keyFromSeed(0x55);

const contacts = (...people) => signed(OWNER.sk, { kind: 3, created_at: NOW - 30 * DAY + people.length, tags: people.map((person) => ['p', person.pubkey]) });
const card = (person, name, created_at) => signed(person.sk, { kind: 0, content: JSON.stringify({ name }), created_at });
const bobCard = card(BOB, 'ボブ', NOW - 9 * DAY);
const carolCard = card(CAROL, 'キャロル', NOW - 5 * DAY);

// リレーごとに持っているものを返す。silent のリレーは、届いた分があっても、最後まで返事をしない
async function load(relays, { cached = null, now = NOW, silent = [] } = {}) {
  const asks = [];
  const query = async (urls, filters) => {
    const own = filters[0].authors.includes(OWNER.pubkey);
    if (!own) for (const filter of filters) asks.push({ url: urls.join(), authors: filter.authors, since: filter.since });
    const events = urls.flatMap((url) => (relays[url] ?? []).filter((event) => filters.some((filter) => filter.kinds.includes(event.kind) && filter.authors.includes(event.pubkey) && event.created_at >= (filter.since ?? 0))));
    return { events, reached: urls.filter((url) => !silent.includes(url)).length };
  };
  const result = await loadAccount(OWNER.pubkey, {
    relays: async () => ({ source: 'indexer', read: Object.keys(relays), write: [] }),
    query,
    cached,
    now: () => now,
  });
  return { asks, events: result.events, names: Object.fromEntries(result.contacts.map((person) => [person.pubkey, person.name])) };
}
const atOf = (events, url, person) => unpackPlaces(events.places).get(`${url} ${person.pubkey}`);

test('初めては全員を読み、次からは、変わった分だけを読む。変わった名前は、次に開いたときに出る', async () => {
  const people = contacts(BOB, CAROL);
  const authors = [BOB.pubkey, CAROL.pubkey];
  const first = await load({ [A]: [people, bobCard, carolCard] });
  assert.deepEqual(first.asks, [{ url: A, authors, since: undefined }]);
  const renamed = card(BOB, '新しいボブ', NOW + 100);
  const second = await load({ [A]: [people, renamed, carolCard] }, { cached: first.events, now: NOW + 200 });
  assert.deepEqual(second.asks, [{ url: A, authors, since: carolCard.created_at - OVERLAP_SECONDS }]);
  assert.deepEqual(second.names, { [BOB.pubkey]: '新しいボブ', [CAROL.pubkey]: 'キャロル' });
  assert.deepEqual(atOf(second.events, A, CAROL), { at: NOW + 100, full: NOW });
});

test('最後まで返事をしなかったリレーは、記録を進めない。ほかのリレーの分は進む', async () => {
  const people = contacts(BOB);
  const relays = { [A]: [people, bobCard], [B]: [people, bobCard] };
  const first = await load(relays, { silent: [B] });
  assert.ok(atOf(first.events, A, BOB));
  assert.equal(atOf(first.events, B, BOB), undefined);
  const second = await load(relays, { cached: first.events });
  assert.deepEqual(second.asks.map(({ url, since }) => [url, since]), [[A, bobCard.created_at - OVERLAP_SECONDS], [B, undefined]]);
  const renamed = card(BOB, '新しいボブ', NOW + 100);
  const third = await load({ [A]: [people, renamed], [B]: [people, renamed] }, { cached: second.events, now: NOW + 200, silent: [B] });
  assert.equal(atOf(third.events, A, BOB).at, NOW + 100);
  assert.equal(atOf(third.events, B, BOB).at, bobCard.created_at, '前のまま');
});

test('ご自身の一覧が読めずに、だれの名前も頼まなかったときも、前の記録は残る', async () => {
  const people = contacts(BOB);
  const first = await load({ [A]: [people, bobCard] });
  const second = await load({ [A]: [] }, { cached: first.events });
  assert.deepEqual(second.asks, []);
  assert.deepEqual(second.events.places, first.events.places);
});

test('新しい連絡先、名前が端末にない人、新しい読み先のリレーは、期間を付けずに読む。外した人の記録は残さない', async () => {
  const first = await load({ [A]: [contacts(BOB), bobCard] });
  const added = await load({ [A]: [contacts(BOB, CAROL), bobCard, carolCard] }, { cached: first.events });
  assert.deepEqual(added.asks, [
    { url: A, authors: [BOB.pubkey], since: bobCard.created_at - OVERLAP_SECONDS },
    { url: A, authors: [CAROL.pubkey], since: undefined },
  ]);
  // 保存が大きすぎて、キャロルの名前が端末に残らなかった
  const trimmed = { ...added.events, profiles: added.events.profiles.filter((event) => event.pubkey === BOB.pubkey) };
  const again = await load({ [A]: [contacts(BOB, CAROL), bobCard, carolCard] }, { cached: trimmed });
  assert.deepEqual(again.asks.filter((ask) => ask.since === undefined).map((ask) => ask.authors), [[CAROL.pubkey]]);
  assert.equal(again.names[CAROL.pubkey], 'キャロル');
  const moved = await load({ [B]: [contacts(BOB), bobCard] }, { cached: first.events });
  assert.deepEqual(moved.asks, [{ url: B, authors: [BOB.pubkey], since: undefined }]);
  assert.deepEqual([...unpackPlaces(moved.events.places).keys()], [`${B} ${BOB.pubkey}`]);
});

test('1日に一度はまるごと読み、遅れてリレーに届いた変更も拾う。時計が戻ったときも、まるごと読む', async () => {
  const people = contacts(BOB, CAROL);
  const first = await load({ [A]: [people, bobCard, carolCard] });
  const late = card(BOB, 'あとから届いた名前', NOW - 7 * DAY);
  const relays = { [A]: [people, late, carolCard] };
  assert.equal((await load(relays, { cached: first.events })).names[BOB.pubkey], 'ボブ');
  assert.equal((await load(relays, { cached: first.events, now: NOW + FULL_EVERY_SECONDS })).names[BOB.pubkey], 'あとから届いた名前');
  assert.equal((await load(relays, { cached: first.events, now: NOW - 100 })).asks[0].since, undefined);
});

test('先の日付のものは、位置に数えない。同じ人の古い版で件数の上限に達したら、進めない', async () => {
  const future = card(BOB, '来年', NOW + 300 * DAY);
  const { events } = await load({ [A]: [contacts(BOB, CAROL), future, carolCard] });
  assert.equal(atOf(events, A, BOB).at, carolCard.created_at);
  const when = { held: new Set(), now: NOW };
  assert.deepEqual(placesAfter(new Map(), A, [BOB.pubkey, CAROL.pubkey], [bobCard, card(BOB, '前', NOW - 20 * DAY)], when), []);
});

test('形の違う記録は捨てる。同じリレーで同じ記録の人は、一つにまとめて保存する', () => {
  const places = new Map([[`${A} ${BOB.pubkey}`, { at: 1, full: 2 }], [`${A} ${CAROL.pubkey}`, { at: 1, full: 2 }]]);
  assert.deepEqual(packPlaces(places), [{ url: A, at: 1, full: 2, authors: [BOB.pubkey, CAROL.pubkey] }]);
  for (const raw of [undefined, 'x', [null], [{ url: A, at: 'x', full: 2, authors: [BOB.pubkey] }], [{ url: A, at: 1, full: 2, authors: ['x'] }]]) {
    assert.equal(unpackPlaces(raw).size, 0);
  }
});
