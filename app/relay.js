// リレーへの問い合わせ。読むための REQ と CLOSE だけを送る。EVENT は送らない（読み込みだけ）。
// 届いたイベントは、形・id・署名を確かめ、頼んだ条件に合うものだけを集める。
import { isValidEvent } from './events.js';
import { readFrom } from './sockets.js';

const MAX_RELAYS = 20;
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_EVENTS = 500;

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

// 頼んだ条件（kinds と authors）に合うか。どれかの条件に合えば通す
function matchesAny(filters, event) {
  return filters.some(
    (filter) =>
      (!Array.isArray(filter.kinds) || filter.kinds.includes(event.kind)) &&
      (!Array.isArray(filter.authors) || filter.authors.includes(event.pubkey)),
  );
}

// 複数のリレーに同じ REQ を送り、EOSE・切断・時間切れまでに届いた、確かめ済みのイベントを集める。
// 接続は、リレーごとに1本を、ほかの読みと分け合う（sockets.js）。断られたリレー（CLOSED）は、時間切れまで待たない。
// urgent は、書く前の読みのように、画面が待っているもの（順番の先頭に入れる）。
// 戻り値は { events, reached }。reached は EOSE を返したリレーの数（0 なら、どこにも届かなかった）。
// onAnswer は、リレーの返事（EOSE）が届くたびに、それまでに届いたイベントで呼ぶ。残りのリレーをあと何ミリ秒待つかを返す
// （いちばん早い締め切りで終える）。返さなければ、全部のリレーが終わるか、時間切れまで待つ。
export function queryRelays(
  relays,
  filters,
  { timeoutMs = DEFAULT_TIMEOUT_MS, maxEvents = DEFAULT_MAX_EVENTS, onAnswer = null, urgent = false, WebSocketImpl = globalThis.WebSocket } = {},
) {
  const urls = [...new Set((relays ?? []).map(normalizeRelayUrl).filter(Boolean))].slice(0, MAX_RELAYS);
  if (urls.length === 0 || !Array.isArray(filters) || filters.length === 0) {
    return Promise.resolve({ events: [], reached: 0 });
  }
  return new Promise((resolve) => {
    const events = new Map();
    const reads = [];
    let reached = 0;
    let waiting = urls.length;
    let finished = false;
    let endsAt = Date.now() + timeoutMs;

    const finish = ({ silent = false } = {}) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      for (const read of reads) read.stop({ silent });
      resolve({ events: [...events.values()], reached });
    };
    // 時間切れ。リレーは返事をしているのに、順番を待たされた読みがあれば、一度だけ、同じ長さを足す
    let extended = false;
    const expire = () => {
      if (extended || !reads.some((read) => read.queued())) {
        finish({ silent: true });
        return;
      }
      extended = true;
      endsAt = Date.now() + timeoutMs;
      timer = setTimeout(expire, timeoutMs);
    };
    let timer = setTimeout(expire, timeoutMs);

    const answered = () => {
      reached += 1;
      const rest = onAnswer?.([...events.values()]);
      if (typeof rest !== 'number' || Date.now() + rest >= endsAt) return;
      endsAt = Date.now() + rest;
      clearTimeout(timer);
      timer = setTimeout(() => finish(), rest);
    };
    const onEnd = (answeredHere) => {
      if (finished) return;
      if (answeredHere) answered();
      waiting -= 1;
      if (waiting === 0) finish();
    };
    const onEvent = (event) => {
      if (events.size < maxEvents && isValidEvent(event) && matchesAny(filters, event)) events.set(event.id, event);
    };
    for (const url of urls) reads.push(readFrom(url, filters, { onEvent, onEnd, urgent, WebSocketImpl }));
  });
}
