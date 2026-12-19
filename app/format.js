// 表示の整え方。名前の優先順位・文字の掃除・頭文字・色相は ghost の foundation.identity に従う。
// プロフィールは他人が書いたデータなので、長さ・制御文字・HTML を前提に扱う（描画は textContent のみ）。
import { npubFromHex } from './bech32.js';

const collator = new Intl.Collator('ja', { sensitivity: 'base', numeric: true });
const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });

export const compareNames = (a, b) => collator.compare(a, b);

// 改行とタブ以外の制御文字、見えない書式文字
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;

export function cleanLine(value, max = 80) {
  if (typeof value !== 'string') return '';
  const text = value.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, max).join('');
}

export function cleanBody(value, max = 2000) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n?/g, '\n').replace(CONTROL, '').trim();
  return Array.from(text).slice(0, max).join('');
}

export function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

const NIP05 = /^([a-z0-9._-]+)@([a-z0-9.-]+\.[a-z]{2,})$/i;

// NIP-05 のアドレス。_@domain はドメインだけを表示する
export function nip05Parts(value) {
  const text = cleanLine(value, 254);
  const match = NIP05.exec(text);
  if (!match) return null;
  const [, local, domain] = match;
  return { local, domain, label: local === '_' ? domain : text };
}

export function npubOf(pubkey) {
  try {
    return npubFromHex(pubkey);
  } catch {
    return '';
  }
}

export function shortNpub(npub) {
  return npub.length > 16 ? `${npub.slice(0, 10)}…${npub.slice(-4)}` : npub;
}

// 名前の優先順位：display_name → name → 確認済みアドレスの@より前 → 省略したNostr ID
export function displayName(profile) {
  const fromProfile = [profile.display_name, profile.name].map((v) => cleanLine(v)).find(Boolean);
  if (fromProfile) return fromProfile;
  if (profile.nip05Verified) {
    const parts = nip05Parts(profile.nip05);
    if (parts && parts.local !== '_') return parts.local;
  }
  return shortNpub(npubOf(profile.pubkey));
}

// 色相は、公開鍵の先頭2バイトを360で割った余り
export function hueFromPubkey(pubkey) {
  return (Number.parseInt(pubkey.slice(0, 4), 16) || 0) % 360;
}

export function avatarTransitionName(pubkey) {
  return `avatar-${pubkey.slice(0, 8)}`;
}

export function initialOf(name) {
  const first = Array.from(graphemes.segment(name))[0];
  return first ? first.segment.toLocaleUpperCase('ja') : '·';
}

const KANA_ROWS = {
  あ: 'あいうえお',
  か: 'かきくけこがぎぐげご',
  さ: 'さしすせそざじずぜぞ',
  た: 'たちつてとだぢづでど',
  な: 'なにぬねの',
  は: 'はひふへほばびぶべぼぱぴぷぺぽ',
  ま: 'まみむめも',
  や: 'やゆよ',
  ら: 'らりるれろ',
  わ: 'わをん',
};
const KANA_TO_ROW = new Map();
for (const [row, chars] of Object.entries(KANA_ROWS)) {
  for (const ch of chars) KANA_TO_ROW.set(ch, row);
}

export const SECTION_ORDER = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...Object.keys(KANA_ROWS), '#'];

// 英字はA〜Z、かなは行、それ以外は「#」
export function sectionKeyOf(name) {
  const first = initialOf(name);
  if (/^[A-Z]$/.test(first)) return first;
  const code = first.codePointAt(0);
  const hiragana = code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : first;
  return KANA_TO_ROW.get(hiragana) ?? '#';
}
