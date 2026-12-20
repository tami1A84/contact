// 相手のリレー一覧（kind:10002、NIP-65）を、インデクサーのリレーに問い合わせて取る。
// インデクサーは信用しない前提で、受け取ったイベントは id・署名・作者・種類を確かめてから使う。
import { isHex64, isValidEvent, newest } from './events.js';
import { normalizeRelayUrl, queryRelays } from './relay.js';

export { normalizeRelayUrl };

// 関係リストを問い合わせる先（オーナーの指定）
export const INDEXER_RELAY = 'wss://directory.yabu.me';

// 一覧が取れなかったときに使うリレー（オーナーの指定）
export const FALLBACK_RELAY = 'wss://yabu.me';

const RELAY_LIST_KIND = 10002;
const MAX_RELAYS = 20; // 読み・書きそれぞれの上限
const MAX_EVENTS = 10; // 1回の問い合わせで受け取る EVENT の上限（検証の負荷を抑える）
const DEFAULT_TIMEOUT_MS = 6000;

// r タグを読みと書きに分ける。印がなければ両方（NIP-65）。知らない印は無視する。
export function parseRelayTags(tags) {
  const read = new Set();
  const write = new Set();
  for (const tag of tags) {
    if (!Array.isArray(tag) || tag[0] !== 'r') continue;
    const url = normalizeRelayUrl(tag[1]);
    if (!url) continue;
    const marker = tag[2];
    if (marker === undefined || marker === '') {
      read.add(url);
      write.add(url);
    } else if (marker === 'read') {
      read.add(url);
    } else if (marker === 'write') {
      write.add(url);
    }
  }
  return { read: [...read].slice(0, MAX_RELAYS), write: [...write].slice(0, MAX_RELAYS) };
}

// 作者と種類が合い、形・id・署名が正しいものだけ true
export function isValidRelayListEvent(event, pubkey) {
  if (!isHex64(pubkey) || !event || typeof event !== 'object') return false;
  if (event.kind !== RELAY_LIST_KIND || event.pubkey !== pubkey) return false;
  return isValidEvent(event);
}

// 有効なイベントの中で最新の一覧を作る。ひとつもなければ null
export function latestRelayList(events, pubkey) {
  const best = newest(events.filter((event) => isValidRelayListEvent(event, pubkey)));
  if (best === null) return null;
  return { createdAt: best.created_at, ...parseRelayTags(best.tags) };
}

// インデクサーに REQ を送り、EOSE までに届いた有効なイベントから一覧を作る。
// 見つからない・時間切れ・接続失敗のときは null。どの場合も購読を閉じ、ソケットも閉じる。
export async function fetchRelayList(
  pubkey,
  { relay = INDEXER_RELAY, timeoutMs = DEFAULT_TIMEOUT_MS, WebSocketImpl = globalThis.WebSocket } = {},
) {
  if (!normalizeRelayUrl(relay) || !isHex64(pubkey)) return null;
  const { events } = await queryRelays([relay], [{ kinds: [RELAY_LIST_KIND], authors: [pubkey], limit: 5 }], {
    timeoutMs,
    maxEvents: MAX_EVENTS,
    WebSocketImpl,
  });
  return latestRelayList(events, pubkey);
}

// 相手に使うリレーを決める。一覧が取れたら、その読みと書き。取れなければ、読みも書きも FALLBACK_RELAY。
// 一覧はあっても片方が空なら、その片方だけ FALLBACK_RELAY にする。
export async function relaysFor(pubkey, options = {}) {
  const list = await fetchRelayList(pubkey, options);
  const fallback = normalizeRelayUrl(FALLBACK_RELAY);
  return {
    source: list ? 'indexer' : 'fallback',
    read: list?.read.length ? list.read : [fallback],
    write: list?.write.length ? list.write : [fallback],
  };
}

// ご自身の書き込み先：ご自身の書き込み用リレー（kind:10002 の write）と、yabu.me。インデクサーは含めない（オーナーの指定）。
// yabu.me は、ご自身の一覧に入っていなくても送る（オーナーの指示、2026-12-19 20:43）。
export function writeUrls(route) {
  const indexer = normalizeRelayUrl(INDEXER_RELAY);
  const urls = [...(route?.write ?? []), FALLBACK_RELAY].map(normalizeRelayUrl).filter((url) => url && url !== indexer);
  return [...new Set(urls)];
}

// ご自身の一覧（0・3・30000・5、マイカードの最新を含む）を読む先：読み先と、書き先（writeUrls）。インデクサーは含めない。
// 書いたものは書き先にだけ届くので、書き先（yabu.me を含む）からも読む。読みだけに無いと、yabu.me に届いた連絡先を
// ご自身のリレーが受け付けなかったとき、読み直しても出ない（issue #24）。
export function ownReadUrls(route) {
  const indexer = normalizeRelayUrl(INDEXER_RELAY);
  const urls = [...(route?.read ?? []), ...writeUrls(route)].map(normalizeRelayUrl).filter((url) => url && url !== indexer);
  return [...new Set(urls)];
}
