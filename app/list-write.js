// リストと連絡先（kind:30000 と kind:3）への書き込みの下書きを作る。送る直前に取り直した最新を元に、差分だけを当てる（flow.contacts-write）。
// ここでは送らない。署名（passkey.js）と送信（publish.js）は、呼び出し側（write.js）が行う。ネットワークも鍵も使わない。
import { cleanLine } from './format.js';
import { isHex64 } from './events.js';
import { DELETION_KIND, LIST_KIND } from './read-model.js';

export const CONTACTS_KIND = 3;
export const MAX_LIST_MEMBERS = 5000;
const ID_MAX = 64;
const TITLE_MAX = 80;

const lower = (value) => String(value ?? '').toLowerCase();

// 公開鍵の形の p タグの人（小文字にそろえ、重複を除く）。人数を数えるのに使う
export function memberKeys(tags) {
  const keys = new Set();
  for (const tag of tags) {
    if (!Array.isArray(tag) || tag[0] !== 'p') continue;
    const key = lower(tag[1]);
    if (isHex64(key)) keys.add(key);
  }
  return keys;
}

// 新しいリストの識別子（d タグ）。ほかのリストと重ならないよう、乱数にする
export function newListId(bytes = crypto.getRandomValues(new Uint8Array(12))) {
  return `l-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

// p タグを1つ足す、または1つ消す。ほかのタグと、p タグの余分な項目（リレーの案内など）は、そのまま残す
function applyMembers(tags, { add, remove }) {
  let next = tags;
  if (remove !== null) next = next.filter((tag) => !(tag[0] === 'p' && lower(tag[1]) === remove));
  if (add !== null && !memberKeys(next).has(add)) next = [...next, ['p', add]];
  return next;
}

// 人数の確認（flow.contacts-write）：0人になる、または2人以上減るときは、確認を経てから書く
function shrinkBlocked(before, after, confirmed) {
  return !confirmed && ((before >= 1 && after === 0) || before - after >= 2);
}

// 公開リストの下書き。
//   latest：送る直前に取り直した、同じ d の最新のリスト。新しいリストなら null。
//   me：自分の公開鍵（16進）。latest の作者と違えば書かない。
//   change：{ d, title?, add?, remove? }。title は、新しいリストの名前、または名前の変更。
//   now：いまの時刻（秒）。created_at は、元より必ず新しくする。
//   confirmed：人数が大きく減る書き込みを、確認済みとして通すか。
// 戻り値は { ok: true, changed, template } か { ok: false, reason, before?, after? }。
// template は未署名の下書き（kind・created_at・tags・content）。changed が false なら、送らなくてよい。
export function planListWrite({ latest, me, change, now, confirmed = false }) {
  const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });
  if (!isHex64(lower(me))) return fail('no-account');
  const d = typeof change?.d === 'string' ? change.d : '';
  if (d.length === 0 || d.length > ID_MAX) return fail('bad-id');
  const add = change.add === undefined || change.add === null ? null : lower(change.add);
  const remove = change.remove === undefined || change.remove === null ? null : lower(change.remove);
  if (add !== null && !isHex64(add)) return fail('bad-key');
  if (remove !== null && !isHex64(remove)) return fail('bad-key');
  const title = change.title === undefined ? undefined : cleanLine(change.title, TITLE_MAX);
  if (title === '') return fail('bad-title');

  if (latest === null) {
    // 新しいリストには名前が要る。人は、作ったあとに足せる（取り除く人はいないので、remove は断る）
    if (title === undefined) return fail('bad-title');
    if (remove !== null) return fail('nothing-to-remove');
    const tags = [
      ['d', d],
      ['title', title],
    ];
    if (add !== null) tags.push(['p', add]);
    return { ok: true, changed: true, template: { kind: LIST_KIND, created_at: now, tags, content: '' } };
  }

  if (latest.kind !== LIST_KIND || lower(latest.pubkey) !== lower(me)) return fail('wrong-event');
  if (latest.tags.find((tag) => tag[0] === 'd')?.[1] !== d) return fail('wrong-list');
  // 中身がある一覧は、暗号化された「自分だけ」のリスト。中身は読まないので、書き換えない
  if (latest.content.trim() !== '') return fail('private');

  let tags = applyMembers(latest.tags, { add, remove });
  if (title !== undefined) {
    const at = tags.findIndex((tag) => tag[0] === 'title');
    tags = at >= 0 ? tags.map((tag, i) => (i === at ? ['title', title] : tag)) : [...tags, ['title', title]];
  }

  const before = memberKeys(latest.tags).size;
  const after = memberKeys(tags).size;
  if (after > MAX_LIST_MEMBERS) return fail('too-many', { before, after });
  if (shrinkBlocked(before, after, confirmed)) return fail('shrinks', { before, after });

  const changed = JSON.stringify(tags) !== JSON.stringify(latest.tags);
  const created_at = Math.max(now, latest.created_at + 1);
  return { ok: true, changed, template: { kind: LIST_KIND, created_at, tags, content: '' } };
}

// リストの削除の依頼（NIP-09 の kind:5）の下書き。消すのは、ご自身のリスト（a タグ「30000:作者:d」で指す）。
//   latest：送る直前に取り直した、同じ d の最新のリスト。無ければ書かない（no-latest は write.js が断る）。
// 送る先は write.js（ご自身の書き込み用リレーと yabu.me）。読むときは、削除の時刻がリストの時刻以上なら出さない（read-model.js）。
export function planListDelete({ latest, me, change, now }) {
  const fail = (reason) => ({ ok: false, reason });
  if (!isHex64(lower(me))) return fail('no-account');
  const d = typeof change?.d === 'string' ? change.d : '';
  if (d.length === 0 || d.length > ID_MAX) return fail('bad-id');
  if (latest === null) return fail('no-latest');
  if (latest.kind !== LIST_KIND || lower(latest.pubkey) !== lower(me)) return fail('wrong-event');
  if (latest.tags.find((tag) => tag[0] === 'd')?.[1] !== d) return fail('wrong-list');
  // 中身がある一覧は「自分だけ」。中身は読まないので、ここでも消さない（今は表示も作成もしない）
  if (latest.content.trim() !== '') return fail('private');

  // 削除は、消すリストより後の時刻で出す（同じ秒にならないように）
  const created_at = Math.max(now, latest.created_at + 1);
  return {
    ok: true,
    changed: true,
    template: {
      kind: DELETION_KIND,
      created_at,
      tags: [
        ['a', `${LIST_KIND}:${lower(me)}:${d}`],
        ['k', String(LIST_KIND)],
      ],
      content: '',
    },
  };
}

// 連絡先（kind:3）の下書き。p タグを1つ足す、または1つ消す。content（リレーの案内などの中身）は、読まずにそのまま残す。
// latest が null なら、まだ連絡先の一覧がない人の新しい一覧（人を足すときだけ）。
// 戻り値の形は planListWrite と同じ。
export function planFollowWrite({ latest, me, change, now, confirmed = false }) {
  const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });
  if (!isHex64(lower(me))) return fail('no-account');
  const add = change?.add === undefined || change?.add === null ? null : lower(change.add);
  const remove = change?.remove === undefined || change?.remove === null ? null : lower(change.remove);
  if (add !== null && !isHex64(add)) return fail('bad-key');
  if (remove !== null && !isHex64(remove)) return fail('bad-key');
  if (add !== null && add === lower(me)) return fail('self');
  if (add === null && remove === null) return fail('nothing-to-change');

  if (latest === null) {
    if (remove !== null) return fail('nothing-to-remove');
    return { ok: true, changed: true, template: { kind: CONTACTS_KIND, created_at: now, tags: [['p', add]], content: '' } };
  }

  if (latest.kind !== CONTACTS_KIND || lower(latest.pubkey) !== lower(me)) return fail('wrong-event');
  const tags = applyMembers(latest.tags, { add, remove });
  const before = memberKeys(latest.tags).size;
  const after = memberKeys(tags).size;
  if (after > MAX_LIST_MEMBERS) return fail('too-many', { before, after });
  if (shrinkBlocked(before, after, confirmed)) return fail('shrinks', { before, after });

  const changed = JSON.stringify(tags) !== JSON.stringify(latest.tags);
  const created_at = Math.max(now, latest.created_at + 1);
  return { ok: true, changed, template: { kind: CONTACTS_KIND, created_at, tags, content: latest.content } };
}
