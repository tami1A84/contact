// 自分の情報を、リレーから読んで一つにまとめる。読むだけで、書き込みはしない。
// 読んだものは、端末に保存したもの（cache.js）と合わせてから画面の形にする。保存したものは、画面を先に出すためだけに使う。
import { isHex64, latestBy, newest } from './events.js';
import { ownReadUrls, relaysFor } from './relay-list.js';
import { queryRelays } from './relay.js';
import { BLOCKS_KIND } from './blocks.js';
import { DELETION_KIND, LIST_KIND, parseContactList, parseLists, parseProfile } from './read-model.js';

const OWN_LIMIT = 300;
const PROFILE_BATCH = 100; // 1回の問い合わせで、作者として並べる人数
const OWN_KINDS = new Set([0, 3, LIST_KIND, DELETION_KIND]);
const EMPTY = Object.freeze({ own: [], profiles: [] });

const tagValue = (event, name) => event.tags.find((tag) => tag[0] === name)?.[1];

// 連絡先（kind:3）の人と、リスト（kind:30000）の中の人。消したリストの中の人は数えない
function peopleOf(own) {
  const contactEvent = newest(own.filter((event) => event.kind === 3));
  const contactKeys = contactEvent ? parseContactList(contactEvent) : [];
  const lists = parseLists(
    own.filter((event) => event.kind === LIST_KIND),
    own.filter((event) => event.kind === DELETION_KIND),
  );
  const memberKeys = lists.flatMap((list) => list.pubkeys ?? []);
  return { contactKeys, lists, personKeys: [...new Set([...contactKeys, ...memberKeys])] };
}

// 集めたイベント（自分の 0・3・30000・5、連絡先とリストの中の人の 0）から、画面が読む形を作る。リレーにはつながない
export function assembleAccount(pubkey, { own, profiles }) {
  const mine = own.filter((event) => event.pubkey === pubkey);
  const { contactKeys, lists, personKeys } = peopleOf(mine);
  const latest = latestBy(
    [...mine, ...profiles].filter((event) => event.kind === 0),
    (event) => event.pubkey,
  );
  const profileOf = (key) => (latest.has(key) ? parseProfile(latest.get(key)) : { pubkey: key });
  return {
    me: profileOf(pubkey),
    hasCard: latest.has(pubkey),
    contacts: contactKeys.map(profileOf),
    people: personKeys.map(profileOf),
    lists,
  };
}

function uniqueById(events) {
  const seen = new Map();
  for (const event of events) if (!seen.has(event.id)) seen.set(event.id, event);
  return [...seen.values()];
}

// 置き換えるもの（0・3）は最新の1件、リスト（30000）は d ごとに最新の1件。消す依頼（5）は、すべて残す
// （消したリストを、あとで出さないため）
function keepLatest(events) {
  const replaced = latestBy(
    events.filter((event) => event.kind === 0 || event.kind === 3),
    (event) => event.kind,
  );
  const lists = latestBy(
    events.filter((event) => event.kind === LIST_KIND && event.tags.some((tag) => tag[0] === 'd')),
    (event) => tagValue(event, 'd'),
  );
  return [...replaced.values(), ...lists.values(), ...events.filter((event) => event.kind === DELETION_KIND)];
}

// 端末に保存していたものと、いま読んだものを一つにする。新しい方を残す（NIP-01、NIP-51）。
// プロフィールは、いまの連絡先とリストの中の人だけを残す（連絡先から先に並べる）。
export function mergeAccountEvents(pubkey, cached, fresh) {
  const own = keepLatest(
    uniqueById([...cached.own, ...fresh.own]).filter((event) => event.pubkey === pubkey && OWN_KINDS.has(event.kind)),
  );
  const { personKeys } = peopleOf(own);
  const wanted = new Set(personKeys);
  const latest = latestBy(
    uniqueById([...cached.profiles, ...fresh.profiles]).filter((event) => event.kind === 0 && wanted.has(event.pubkey)),
    (event) => event.pubkey,
  );
  const profiles = personKeys.filter((key) => latest.has(key)).map((key) => latest.get(key));
  return { own, profiles };
}

// 戻り値：{ ok, source, events, blocks, me, hasCard, contacts, people, lists }。
// blocks は、ご自身のブロックの一覧（kind:10000）。保存は blocked.js がする。
// events は、読んだものと cached（端末に保存していたもの）を合わせたもの。保存し直すのは、この中身。
// contacts は連絡先（kind:3）の人。people は連絡先とリストの中の人（連絡先でない人も入る）。
// hasCard は、ご自身のマイカード（kind:0）が見つかったか。lists は、消したもの（kind:5）を外して返す。
// どのリレーからも返事がなければ ok は false
export async function loadAccount(pubkey, { relays = relaysFor, query = queryRelays, timeoutMs, cached = null } = {}) {
  if (!isHex64(pubkey)) return { ok: false };
  const route = await relays(pubkey);
  // 自分の情報（0・3・30000、消した依頼の kind:5）は、読み先と書き先の両方から読む。書き先には yabu.me も入る（書いたものは書き先にだけ届くため。issue #24）
  const ownRelays = ownReadUrls(route);
  const own = await query(
    ownRelays,
    [
      { kinds: [0, 3, LIST_KIND, BLOCKS_KIND], authors: [pubkey], limit: OWN_LIMIT },
      { kinds: [DELETION_KIND], authors: [pubkey], limit: OWN_LIMIT },
    ],
    { timeoutMs },
  );
  if (own.reached === 0) return { ok: false, source: route.source };

  const ownEvents = own.events.filter((event) => event.pubkey === pubkey);
  // リストの中の人は、連絡先でなくても名前を読む（一覧の人数と、中に出す人を合わせるため）
  const { personKeys } = peopleOf(ownEvents);

  const batches = [];
  for (let i = 0; i < personKeys.length; i += PROFILE_BATCH) batches.push(personKeys.slice(i, i + PROFILE_BATCH));
  const results = await Promise.all(
    batches.map((authors) => query(route.read, [{ kinds: [0], authors, limit: authors.length }], { timeoutMs })),
  );
  const fresh = {
    own: ownEvents,
    profiles: results.flatMap((result) => result.events).filter((event) => event.kind === 0),
  };
  const events = mergeAccountEvents(pubkey, cached ?? EMPTY, fresh);
  const blocks = ownEvents.filter((event) => event.kind === BLOCKS_KIND);
  return { ok: true, source: route.source, events, blocks, ...assembleAccount(pubkey, events) };
}
