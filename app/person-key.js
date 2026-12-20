// 入力や読み取った文字から、人の公開鍵（16進数）を取り出す。形が違えば null。
// 受け付けるのは、npub1…、公開鍵（64文字の16進数）、それに nostr: の付いた npub（NIP-21。QRコードには、この形で入ることがある）。
import { hexFromNpub } from './bech32.js';
import { isHex64 } from './events.js';

const NOSTR_URI = 'nostr:';

export function personKeyFrom(text) {
  let value = String(text ?? '').trim();
  if (value.toLowerCase().startsWith(NOSTR_URI)) value = value.slice(NOSTR_URI.length).trim();
  value = value.toLowerCase();
  if (isHex64(value)) return value;
  if (value.startsWith('npub1')) {
    try {
      return hexFromNpub(value);
    } catch {
      return null;
    }
  }
  return null;
}
