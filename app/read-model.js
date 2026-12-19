// 読んだイベントを、画面が使う形にする。中身は他人が書いたものとして扱い、文字と長さを整える。
import { cleanBody, cleanLine, compareNames } from './format.js';
import { isHex64, latestBy } from './events.js';

export const LIST_KIND = 30000;
export const DELETION_KIND = 5; // 削除の依頼（NIP-09）。消したリストを、読み直しても出さないために読む
const MAX_PEOPLE = 5000;
const PROFILE_LIMITS = { name: 80, display_name: 80, picture: 2048, website: 2048, nip05: 254, lud16: 254 };

// プロフィール（kind:0）。文字でない項目や、長すぎる項目は落とす。壊れた JSON は、公開鍵だけにする
export function parseProfile(event) {
  const profile = { pubkey: event.pubkey };
  let data = null;
  try {
    data = JSON.parse(event.content);
  } catch {
    return profile;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return profile;
  for (const [key, max] of Object.entries(PROFILE_LIMITS)) {
    const value = cleanLine(data[key], max);
    if (value) profile[key] = value;
  }
  const about = cleanBody(data.about, 2000);
  if (about) profile.about = about;
  return profile;
}

// 連絡先（kind:3）の p タグ。公開鍵の形のものだけ、重複を除いて順に取る
export function parseContactList(event) {
  const keys = [];
  const seen = new Set();
  for (const tag of event.tags) {
    if (tag[0] !== 'p') continue;
    const key = String(tag[1] ?? '').toLowerCase();
    if (!isHex64(key) || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
    if (keys.length >= MAX_PEOPLE) break;
  }
  return keys;
}

function tagValue(event, name) {
  return event.tags.find((tag) => tag[0] === name)?.[1];
}

// 削除の依頼（kind:5）の記録：「作者:d」→ いちばん新しい削除の時刻。
// 作者ご自身の依頼で、リスト（30000:作者:d）を指すものだけを数える。
function deletionTimes(deletions) {
  const times = new Map();
  for (const deletion of deletions) {
    if (deletion.kind !== DELETION_KIND) continue;
    for (const tag of deletion.tags) {
      if (tag[0] !== 'a' || typeof tag[1] !== 'string') continue;
      const [kind, author, ...rest] = tag[1].split(':');
      if (kind !== String(LIST_KIND) || author !== deletion.pubkey || rest.length === 0) continue;
      const key = `${author}:${rest.join(':')}`;
      times.set(key, Math.max(times.get(key) ?? 0, deletion.created_at));
    }
  }
  return times;
}

// 自分のリスト（kind:30000）。d タグごとに最新の1件を残す。
// 中身（content）があるものは暗号化された「自分だけ」のリストなので、中身は読まず pubkeys は null にする。
// 消したリスト（削除の時刻が、リストの時刻以上）は、リレーが消していなくても出さない。
export function parseLists(events, deletions = []) {
  const sets = events.filter((event) => event.kind === LIST_KIND && event.tags.some((tag) => tag[0] === 'd'));
  const latest = latestBy(sets, (event) => tagValue(event, 'd'));
  const removed = deletionTimes(deletions);
  const lists = [];
  for (const [d, event] of latest) {
    const removedAt = removed.get(`${event.pubkey}:${d}`);
    if (removedAt !== undefined && removedAt >= event.created_at) continue;
    const isPrivate = event.content.trim() !== '';
    const title = cleanLine(tagValue(event, 'title'), 80) || cleanLine(d, 80) || '無題';
    lists.push({ d, title, isPrivate, pubkeys: isPrivate ? null : parseContactList(event) });
  }
  return lists.sort((a, b) => compareNames(a.title, b.title));
}
