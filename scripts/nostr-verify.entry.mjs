// app/vendor/nostr-verify.js の元。ブラウザに渡すのは、イベントの id と署名を確かめる部分だけ。
// 変えたら `npm run vendor` で作り直す（依存は @noble/curves と @noble/hashes、どちらも MIT）。
export { schnorr } from '@noble/curves/secp256k1.js';
export { sha256 } from '@noble/hashes/sha2.js';
export { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
