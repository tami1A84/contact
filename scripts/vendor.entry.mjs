// app/vendor/nostr.js の元。ブラウザに渡すのは、署名の検証（relay-list）、パスキーで鍵を扱う部分（passkey）、
// NWC の暗号化（nip04.js）の鍵の共有（secp256k1 の ECDH）だけ。
// 変えたら `npm run vendor` で作り直す。依存はどれも MIT（@noble/*、nosskey-sdk、@rx-nostr/crypto）。
export { schnorr, secp256k1 } from '@noble/curves/secp256k1.js';
export { sha256 } from '@noble/hashes/sha2.js';
export { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
export { NosskeyManager, isNostrKeyInfo, isPrfSupported } from 'nosskey-sdk';
