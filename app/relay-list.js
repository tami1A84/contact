// 相手のリレー一覧（kind:10002、NIP-65）を、インデクサーのリレーに問い合わせて取る。
// インデクサーは信用しない前提で、受け取ったイベントは id・署名・作者・種類を確かめてから使う。
import { bytesToHex, hexToBytes, schnorr, sha256 } from './vendor/nostr-verify.js';

// 関係リストを問い合わせる先（オーナーの指定）
export const INDEXER_RELAY = 'wss://directory.yabu.me';

// 一覧が取れなかったときに使うリレー（オーナーの指定）
export const FALLBACK_RELAY = 'wss://yabu.me';

const RELAY_LIST_KIND = 10002;
const MAX_RELAYS = 20; // 読み・書きそれぞれの上限
const MAX_EVENTS = 10; // 1回の問い合わせで受け取る EVENT の上限（検証の負荷を抑える）
const DEFAULT_TIMEOUT_MS = 6000;
const HEX64 = /^[0-9a-f]{64}$/;
const HEX128 = /^[0-9a-f]{128}$/;
const encoder = new TextEncoder();

// wss:// の正しい URL だけを通す。ws・https・認証情報つきは捨てる。
export function normalizeRelayUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 256) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'wss:' || !url.host || url.username || url.password) return null;
  return url.href;
}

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

// NIP-01 の id：[0, 作者, 時刻, 種類, タグ, 内容] を JSON にして SHA-256
export function eventId(event) {
  const serialized = JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content]);
  return bytesToHex(sha256(encoder.encode(serialized)));
}

// 作者と種類が合い、id と署名が正しいものだけ true
export function isValidRelayListEvent(event, pubkey) {
  if (typeof pubkey !== 'string' || !HEX64.test(pubkey)) return false;
  if (!event || typeof event !== 'object') return false;
  if (event.kind !== RELAY_LIST_KIND || event.pubkey !== pubkey) return false;
  if (typeof event.id !== 'string' || !HEX64.test(event.id)) return false;
  if (typeof event.sig !== 'string' || !HEX128.test(event.sig)) return false;
  if (!Number.isSafeInteger(event.created_at) || event.created_at < 0) return false;
  if (!Array.isArray(event.tags) || typeof event.content !== 'string') return false;
  if (eventId(event) !== event.id) return false;
  try {
    return schnorr.verify(hexToBytes(event.sig), hexToBytes(event.id), hexToBytes(pubkey));
  } catch {
    return false;
  }
}

// 同じ時刻なら id の辞書順で小さい方を選ぶ（NIP-01）
function isNewer(a, b) {
  if (a.created_at !== b.created_at) return a.created_at > b.created_at;
  return a.id < b.id;
}

// 有効なイベントの中で最新の一覧を作る。ひとつもなければ null
export function latestRelayList(events, pubkey) {
  let best = null;
  for (const event of events) {
    if (!isValidRelayListEvent(event, pubkey)) continue;
    if (best === null || isNewer(event, best)) best = event;
  }
  if (best === null) return null;
  return { createdAt: best.created_at, ...parseRelayTags(best.tags) };
}

// インデクサーに REQ を送り、EOSE までに届いた有効なイベントから一覧を作る。
// 見つからない・時間切れ・接続失敗のときは null。どの場合も購読を閉じ、ソケットも閉じる。
export function fetchRelayList(
  pubkey,
  { relay = INDEXER_RELAY, timeoutMs = DEFAULT_TIMEOUT_MS, WebSocketImpl = globalThis.WebSocket } = {},
) {
  const url = normalizeRelayUrl(relay);
  if (!url || typeof pubkey !== 'string' || !HEX64.test(pubkey)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const subId = `relay-list-${Math.random().toString(36).slice(2, 10)}`;
    const events = [];
    let socket = null;
    let timer = null;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        socket?.send(JSON.stringify(['CLOSE', subId]));
      } catch {
        // 接続前や切断後は送れない
      }
      try {
        socket?.close();
      } catch {
        // 閉じられなくても結果は変わらない
      }
      resolve(latestRelayList(events, pubkey));
    };
    timer = setTimeout(finish, timeoutMs);
    try {
      socket = new WebSocketImpl(url);
    } catch {
      finish();
      return;
    }
    socket.onopen = () => {
      socket.send(JSON.stringify(['REQ', subId, { kinds: [RELAY_LIST_KIND], authors: [pubkey], limit: 5 }]));
    };
    socket.onmessage = (message) => {
      let data;
      try {
        data = JSON.parse(message.data);
      } catch {
        return;
      }
      if (!Array.isArray(data) || data[1] !== subId) return;
      if (data[0] === 'EOSE') finish();
      else if (data[0] === 'EVENT' && events.length < MAX_EVENTS) events.push(data[2]);
    };
    socket.onerror = finish;
    socket.onclose = finish;
  });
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
