// 相手のリレー一覧（kind:10002、NIP-65）を、5か所の調べ先（インデクサー）に問い合わせて取る。
// インデクサーは信用しない前提で、受け取ったイベントは id・署名・作者・種類を確かめてから使う。
import { isHex64, isValidEvent, newest } from './events.js';
import { normalizeRelayUrl, queryRelays } from './relay.js';

export { normalizeRelayUrl };

// 調べるだけに使うリレー（オーナーの指定）。読み・書きの先からは外す
export const INDEXER_RELAY = 'wss://directory.yabu.me';

// 一覧が取れなかったときに使うリレー（オーナーの指定）
export const FALLBACK_RELAY = 'wss://yabu.me';

// 関係リストを問い合わせる先。ほかの7つのアプリのアグリゲーターと同じ5か所（foundation.family。オーナーの依頼、2026-12-27）。
// 1か所だけだと、そこが止まったときに調べられず、古い一覧が返ることもある。まとめて聞き、作者ごとにいちばん新しいものを使う
export const INDEXER_RELAYS = [
  INDEXER_RELAY,
  FALLBACK_RELAY,
  'wss://purplepag.es',
  'wss://user.kindpag.es',
  'wss://indexer.coracle.social',
];
// 返事をしない調べ先に、待たされないための長さ。どこかから返事が届いたあと、残りをここまで待つ
export const NEWER_WAIT_MS = 300; // 頼んだ人の一覧がそろっているとき（もっと新しい版が、ほかにあるかもしれない）
const MISSING_WAIT_MS = 2000; // まだ見つからない人がいるとき

const RELAY_LIST_KIND = 10002;
const MAX_RELAYS = 20; // 読み・書きそれぞれの上限
const MAX_EVENTS = 10 * INDEXER_RELAYS.length; // 1回の問い合わせで受け取る EVENT の上限（検証の負荷を抑える）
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

// 残りの調べ先を、あと何ミリ秒待つか（relay.js の onAnswer）。
// careful は、書く前にご自身の一覧を調べるとき。古い一覧で送り先を決めないように、そろっていても長く待つ
export function waitForOthers(events, authors, { careful = false } = {}) {
  const found = new Set(events.map((event) => event.pubkey));
  return !careful && authors.every((pubkey) => found.has(pubkey)) ? NEWER_WAIT_MS : MISSING_WAIT_MS;
}

// 5か所の調べ先に REQ を送り、EOSE までに届いた有効なイベントから一覧を作る。
// 見つからない・時間切れ・接続失敗のときは null。どの場合も購読を閉じ、ソケットも閉じる。
export async function fetchRelayList(
  pubkey,
  { relays = INDEXER_RELAYS, careful = false, timeoutMs = DEFAULT_TIMEOUT_MS, WebSocketImpl = globalThis.WebSocket } = {},
) {
  if (!isHex64(pubkey)) return null;
  const { events } = await queryRelays(relays, [{ kinds: [RELAY_LIST_KIND], authors: [pubkey], limit: 5 }], {
    timeoutMs,
    maxEvents: MAX_EVENTS,
    onAnswer: (found) => waitForOthers(found, [pubkey], { careful }),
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
// 調べ先に足した3つは、ご自身の一覧に入っていれば、今までどおり普通のリレーとして使う。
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
