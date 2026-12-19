// テスト用の署名。検証（app/ の vendor）とは別の実装（@noble の本体）で作る
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

export function keyFromSeed(byte) {
  const sk = new Uint8Array(32).fill(byte);
  return { sk, pubkey: bytesToHex(schnorr.getPublicKey(sk)) };
}

export function signed(sk, { kind = 1, created_at = 1700000000, tags = [], content = '' } = {}) {
  const pubkey = bytesToHex(schnorr.getPublicKey(sk));
  const serialized = JSON.stringify([0, pubkey, created_at, kind, tags, content]);
  const id = bytesToHex(sha256(new TextEncoder().encode(serialized)));
  const sig = bytesToHex(schnorr.sign(hexToBytes(id), sk));
  return { id, pubkey, created_at, kind, tags, content, sig };
}
