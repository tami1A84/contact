// マイカード（kind:0）の下書き（flow.contacts-write）。送る直前に取り直した最新の内容を元に、変えた項目だけを当てる。
// 知らない項目（画像、認証済みアドレスなど）と、知らないタグは、そのまま残す。
// ここでは送らない（署名と送信は write.js が行う）。ネットワークも鍵も使わない。
import { cleanBody, cleanLine, httpsUrl } from './format.js';
import { isHex64 } from './events.js';

export const PROFILE_KIND = 0;

const LIGHTNING_ADDRESS = /^[^\s@]+@[^\s@]+$/;

// 入れられる項目。文字は、表示と同じ長さ・形に整えてから使う。'' を入れると、その項目を消す
const RULES = Object.freeze({
  name: { clean: (value) => cleanLine(value, 80), valid: () => true },
  about: { clean: (value) => cleanBody(value, 2000), valid: () => true },
  website: { clean: (value) => String(value ?? '').trim(), valid: (value) => httpsUrl(value) !== null },
  lud16: { clean: (value) => cleanLine(value, 254), valid: (value) => LIGHTNING_ADDRESS.test(value) },
});

const lower = (value) => String(value ?? '').toLowerCase();

// この画面で変えられる項目。それ以外（nip05・picture など）は、書き込みの中でそのまま残す
export const PROFILE_FIELDS = Object.freeze(Object.keys(RULES));

// 入れた文字を、表示と同じ形に整える（画面に先に出すときと、保存するときに使う）。'' は、その項目を消す
export function cleanProfileField(key, value) {
  return RULES[key]?.clean(value) ?? '';
}

// 公開するマイカードの下書き。
//   latest：送る直前に取り直した、ご自身の最新の kind:0。無ければ書かない（ほかの項目を消さないため）。
//   me：自分の公開鍵（16進）。latest の作者と違えば書かない。
//   change：{ name?, about?, website?, lud16? }。undefined は変えない、'' は消す。
//   now：いまの時刻（秒）。created_at は、元より必ず新しくする。
// 戻り値は planListWrite と同じ形：{ ok: true, changed, template } か { ok: false, reason }。
export function planProfileWrite({ latest, me, change, now }) {
  const fail = (reason) => ({ ok: false, reason });
  if (!isHex64(lower(me))) return fail('no-account');
  if (latest === null) return fail('no-profile');
  if (latest.kind !== PROFILE_KIND || lower(latest.pubkey) !== lower(me)) return fail('wrong-event');

  let data;
  try {
    data = JSON.parse(latest.content);
  } catch {
    return fail('bad-profile');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('bad-profile');

  const edits = change ?? {};
  if (Object.keys(edits).some((key) => !(key in RULES))) return fail('bad-field');

  const next = { ...data };
  for (const [key, rule] of Object.entries(RULES)) {
    if (edits[key] === undefined) continue;
    const value = rule.clean(edits[key]);
    // 変わらない項目は、中身をそのまま残す（整え直して書き換えない）。形が今の基準に合わなくても、触らなければ断らない
    if (typeof data[key] === 'string' && rule.clean(data[key]) === value) continue;
    if (value !== '' && !rule.valid(value)) return fail('bad-field');
    if (value === '') delete next[key];
    else next[key] = value;
  }

  const changed = JSON.stringify(next) !== JSON.stringify(data);
  const created_at = Math.max(now, latest.created_at + 1);
  return {
    ok: true,
    changed,
    template: { kind: PROFILE_KIND, created_at, tags: latest.tags, content: JSON.stringify(next) },
  };
}
