// 連絡先カードから、その人にメッセージを送る（issue #20。オーナーの決定、2026-12-21：アプリを切り替えずに送る）。
// 包み方は「メッセージ」と同じ NIP-17（kind:14 → seal kind:13 → gift wrap kind:1059）。決まりは「メッセージ」の flow.send と flow.relays に合わせる。
//   1. 本文の kind:14（署名しない）。pubkey は自分、p タグは相手。created_at は今。
//   2. seal（kind:13）：kind:14 を NIP-44 で宛先に暗号化し、自分の鍵（パスキー）で署名。tags は空。
//   3. gift wrap（kind:1059）：seal を使い捨ての鍵で NIP-44 暗号化し、使い捨ての鍵で署名。p タグは宛先だけ。
//   4. 自分宛てにも同じ手順で包み、自分の受信用のリレーへ送る（「メッセージ」で会話として読めるように）。
// seal と gift wrap の created_at は、今から最大2日前までの乱数。使い捨ての鍵は包みごとに作り、使ったら消す。
// 送り先は相手の kind:10050（受信用のリレー）だけ。取れないときは送らない（推測したリレーへは送らない）。インデクサーには送らない。
// kind:4（NIP-04）は使わない。
import { bytesToHex, secp256k1 } from './vendor/nostr.js';
import { eventId, isValidEvent } from './events.js';
import { nip44Encrypt } from './nip44.js';
import { signWithSecret } from './local-sign.js';
import { normalizeRelayUrl } from './relay.js';

export const KIND_CHAT = 14;
export const KIND_SEAL = 13;
export const KIND_WRAP = 1059;
export const KIND_INBOX = 10050;
export const MAX_INBOX = 3;
// 本文の上限（NIP-44 の平文は 65535 バイトまで。包みの中の JSON も入るので、余裕をとる）
export const MAX_MESSAGE_BYTES = 32 * 1024;

// 受信用のリレー（kind:10050）を探すところ。「メッセージ」と同じアグリゲーターリレー（いちばん新しいものを使う）
export const INBOX_LOOKUP_RELAYS = Object.freeze([
  'wss://directory.yabu.me',
  'wss://yabu.me',
  'wss://purplepag.es',
  'wss://user.kindpag.es',
  'wss://indexer.coracle.social',
]);

const TWO_DAYS = 2 * 24 * 60 * 60;
const now = () => Math.floor(Date.now() / 1000);
const HEX64 = /^[0-9a-f]{64}$/;

// seal と gift wrap の時刻：今から最大2日前までの乱数
export function randomPast(base = now()) {
  const r = new Uint32Array(1);
  crypto.getRandomValues(r);
  return base - (r[0] % TWO_DAYS);
}

// 本文が送れる形か。空（空白だけ）と、長すぎるものは送らない
export function messageProblem(text) {
  const value = String(text ?? '');
  if (value.trim() === '') return 'empty';
  if (new TextEncoder().encode(value).length > MAX_MESSAGE_BYTES) return 'too-long';
  return null;
}

// 本文の kind:14（署名しない rumor）
export function makeRumor(me, peer, text, createdAt = now()) {
  const base = { pubkey: me, created_at: createdAt, kind: KIND_CHAT, tags: [['p', peer]], content: String(text) };
  return { ...base, id: eventId(base) };
}

// kind:10050 から受信用のリレーを取り出す（wss の形のものだけ、重ならず、3つまで）
export function inboxRelaysOf(event) {
  const out = [];
  for (const tag of event?.tags ?? []) {
    if (!Array.isArray(tag) || tag[0] !== 'relay' || typeof tag[1] !== 'string') continue;
    const url = normalizeRelayUrl(tag[1]);
    if (url && !out.includes(url)) out.push(url);
  }
  return out.slice(0, MAX_INBOX);
}

// 届いた kind:10050 のうち、その人のもので、確かめが通ったいちばん新しいもの
export function latestInbox(events, pubkey) {
  let best = null;
  for (const event of events ?? []) {
    if (event?.kind !== KIND_INBOX || event.pubkey !== pubkey || !isValidEvent(event)) continue;
    if (!best || event.created_at > best.created_at) best = event;
  }
  return best;
}

// 受信用のリレーを読む。query は relay.js の queryRelays（読み込みは REQ と CLOSE だけ）
export async function fetchInbox(pubkey, { query }) {
  const { events } = await query(INBOX_LOOKUP_RELAYS, [{ kinds: [KIND_INBOX], authors: [pubkey], limit: 5 }]);
  const event = latestInbox(events, pubkey);
  return event ? inboxRelaysOf(event) : [];
}

// rumor を1人宛てに seal して gift wrap する。recipient は相手か自分。
// encryptForMe(宛先, 平文) と signAsMe(テンプレート) は、自分の鍵（パスキー）で暗号化・署名する（秘密鍵は SDK の外に出ない）
export async function wrapFor(rumor, recipient, { encryptForMe, signAsMe }) {
  if (!HEX64.test(recipient)) throw new Error('bad-recipient');
  const sealContent = await encryptForMe(recipient, JSON.stringify(rumor));
  const seal = await signAsMe({ kind: KIND_SEAL, content: sealContent, tags: [], created_at: randomPast() });
  if (!isValidEvent(seal) || seal.pubkey !== rumor.pubkey) throw new Error('seal-not-signed');

  const ephemeral = secp256k1.utils.randomSecretKey();
  try {
    const secretHex = bytesToHex(ephemeral);
    const content = await nip44Encrypt(secretHex, recipient, JSON.stringify(seal));
    return signWithSecret({ kind: KIND_WRAP, content, tags: [['p', recipient]], created_at: randomPast() }, secretHex);
  } finally {
    ephemeral.fill(0);
  }
}

// 送る。相手の受信用のリレーで1つでも OK true が返れば sent。相手の受信用のリレーがなければ送らない（no-inbox）。
// 自分の受信用のリレーがあれば、自分宛ての包みも送る（届かなくても、相手に届けば sent）。
// 自分宛ての結果は selfCopy に返す：sent（届いた）、failed（どこにも届かなかった）、no-inbox（自分の受信用のリレーがない）。
// 自分宛てが届かないと、「メッセージ」のアプリにこの会話が出ないので、画面で伝える（write-actions.js）。
export async function sendDirectMessage({ me, peer, text, deps }) {
  const { query, publish, encryptForMe, signAsMe } = deps;
  if (messageProblem(text)) throw new Error('bad-message');
  const [peerInbox, ownInbox] = await Promise.all([fetchInbox(peer, { query }), fetchInbox(me, { query })]);
  if (peerInbox.length === 0) return { status: 'no-inbox' };
  const rumor = makeRumor(me, peer, text);
  const toPeer = await wrapFor(rumor, peer, { encryptForMe, signAsMe });
  const toSelf = ownInbox.length ? await wrapFor(rumor, me, { encryptForMe, signAsMe }) : null;
  const [peerResult, selfResult] = await Promise.all([
    publish(toPeer, peerInbox),
    toSelf ? publish(toSelf, ownInbox) : Promise.resolve(null),
  ]);
  const selfCopy = !toSelf ? 'no-inbox' : selfResult.accepted.length > 0 ? 'sent' : 'failed';
  return { status: peerResult.accepted.length > 0 ? 'sent' : 'failed', selfCopy };
}
