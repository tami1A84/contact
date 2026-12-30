// 連絡先の人の名前と写真（kind:0）を、どこまで読んだか（リレーと人の組ごと）。開くたびに全員を読み直さず、変わった分だけを読むため（account.js）。
// 考え方は、ポストの投稿の読み（post の app/places.js）と同じ。形は「リレーの URL 公開鍵」→ { at, full }。
// - at：そのリレーから読めた、いちばん新しいイベントの時刻。端末の時計ではなく、届いたものの時刻で決める。先の日付のもの（いまより後）は、数えない。
// - full：期間を付けずに、まるごと読んだ時刻。
// 進めるのは、リレーが最後まで返事（EOSE）をしたときだけ。つながらない・断られた・時間切れのときは、前のまま。
// 名前と写真と同じ記録に保存する（cache.js）。端末に名前がない人は、記録があっても、期間を付けずに頼む。
import { isHex64 } from './events.js';

export const OVERLAP_SECONDS = 6 * 3600; // 続きを読むときに重ねる長さ。遅れてリレーに届いた変更を拾う
export const FULL_EVERY_SECONDS = 86400; // これだけたったら、まるごと読み直す。重ねた長さより遅れて届いた変更を拾う

export const placeKey = (url, pubkey) => `${url} ${pubkey}`;

// 変わった分だけを読んでよい組なら、その記録。初めての組・まるごと読み直すころ・時計が戻って記録のほうが先になったとき・名前が端末にない人は null
function usable(places, url, pubkey, { held, now }) {
  const place = held.has(pubkey) ? places.get(placeKey(url, pubkey)) : null;
  return place && place.at <= now && place.full <= now && now - place.full < FULL_EVERY_SECONDS ? place : null;
}

// 一つのリレーへの頼み方。変わった分だけでよい人と、まるごと読む人を、条件で分ける。held は、名前が端末にある人
export function profileFilters(places, url, authors, when) {
  const found = authors.map((pubkey) => usable(places, url, pubkey, when));
  const next = authors.filter((_, i) => found[i]);
  const whole = authors.filter((_, i) => !found[i]);
  const since = Math.max(0, Math.min(...found.filter(Boolean).map((place) => place.at)) - OVERLAP_SECONDS);
  return [
    next.length && { kinds: [0], authors: next, since, limit: next.length },
    whole.length && { kinds: [0], authors: whole, limit: whole.length },
  ].filter(Boolean);
}

// リレーが返事をしたあとの、新しい記録。places と when は、頼んだときと同じものを渡す。進めないときは空
export function placesAfter(places, url, authors, events, when) {
  // 同じ人の古い版まで返して、件数の上限に達したときは、届いていない人がいるかもしれない
  if (events.length >= authors.length && new Set(events.map((event) => event.pubkey)).size < authors.length) return [];
  const before = authors.map((pubkey) => usable(places, url, pubkey, when));
  const at = Math.max(0, ...before.map((place) => place?.at ?? 0), ...events.map((event) => event.created_at).filter((time) => time <= when.now));
  return at ? authors.map((pubkey, i) => [placeKey(url, pubkey), { at, full: before[i]?.full ?? when.now }]) : [];
}

// 端末に保存する形：同じリレーで記録が同じ人は、一つにまとめる
export function packPlaces(places) {
  const groups = new Map();
  for (const [key, { at, full }] of places) {
    const [url, pubkey] = key.split(' ');
    const name = `${url} ${at} ${full}`;
    if (!groups.has(name)) groups.set(name, { url, at, full, authors: [] });
    groups.get(name).authors.push(pubkey);
  }
  return [...groups.values()];
}

// 保存から読む。形の違うものは捨てる（その組は、まるごと読み直す）
export function unpackPlaces(raw) {
  const places = new Map();
  const isTime = (value) => Number.isSafeInteger(value) && value > 0;
  for (const group of Array.isArray(raw) ? raw : []) {
    if (typeof group?.url !== 'string' || !isTime(group.at) || !isTime(group.full) || !Array.isArray(group.authors)) continue;
    for (const pubkey of group.authors.filter(isHex64)) places.set(placeKey(group.url, pubkey), { at: group.at, full: group.full });
  }
  return places;
}
