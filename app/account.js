// 自分の情報を、リレーから読んで一つにまとめる。読むだけで、書き込みはしない。
import { isHex64, latestBy, newest } from './events.js';
import { relaysFor } from './relay-list.js';
import { queryRelays } from './relay.js';
import { DELETION_KIND, LIST_KIND, parseContactList, parseLists, parseProfile } from './read-model.js';

const OWN_LIMIT = 300;
const PROFILE_BATCH = 100; // 1回の問い合わせで、作者として並べる人数

// 戻り値：{ ok, source, me, hasCard, contacts, people, lists }。
// contacts は連絡先（kind:3）の人。people は連絡先とリストの中の人（連絡先でない人も入る）。
// hasCard は、ご自身のマイカード（kind:0）が見つかったか。lists は、消したもの（kind:5）を外して返す。
// どのリレーからも返事がなければ ok は false
export async function loadAccount(pubkey, { relays = relaysFor, query = queryRelays, timeoutMs } = {}) {
  if (!isHex64(pubkey)) return { ok: false };
  const route = await relays(pubkey);
  // 自分の情報（0・3・30000、消した依頼の kind:5）は、読み先と書き先の両方から読む。書いたものは書き先にだけ届くため（2026-12-19）
  const ownRelays = [...new Set([...route.read, ...route.write])];
  const own = await query(
    ownRelays,
    [
      { kinds: [0, 3, LIST_KIND], authors: [pubkey], limit: OWN_LIMIT },
      { kinds: [DELETION_KIND], authors: [pubkey], limit: OWN_LIMIT },
    ],
    { timeoutMs },
  );
  if (own.reached === 0) return { ok: false, source: route.source };

  const ownEvents = own.events.filter((event) => event.pubkey === pubkey);
  const contactEvent = newest(ownEvents.filter((event) => event.kind === 3));
  const contactKeys = contactEvent ? parseContactList(contactEvent) : [];
  const lists = parseLists(
    ownEvents.filter((event) => event.kind === LIST_KIND),
    ownEvents.filter((event) => event.kind === DELETION_KIND),
  );
  // リストの中の人は、連絡先でなくても名前を読む（一覧の人数と、中に出す人を合わせるため）
  const memberKeys = lists.flatMap((list) => list.pubkeys ?? []);
  const personKeys = [...new Set([...contactKeys, ...memberKeys])];

  const batches = [];
  for (let i = 0; i < personKeys.length; i += PROFILE_BATCH) batches.push(personKeys.slice(i, i + PROFILE_BATCH));
  const results = await Promise.all(
    batches.map((authors) => query(route.read, [{ kinds: [0], authors, limit: authors.length }], { timeoutMs })),
  );
  const profileEvents = [
    ...ownEvents.filter((event) => event.kind === 0),
    ...results.flatMap((result) => result.events).filter((event) => event.kind === 0),
  ];
  const profiles = latestBy(profileEvents, (event) => event.pubkey);
  const profileOf = (key) => (profiles.has(key) ? parseProfile(profiles.get(key)) : { pubkey: key });

  return {
    ok: true,
    source: route.source,
    me: profileOf(pubkey),
    hasCard: profiles.has(pubkey),
    contacts: contactKeys.map(profileOf),
    people: personKeys.map(profileOf),
    lists,
  };
}
