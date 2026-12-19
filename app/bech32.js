// NIP-19 の npub・nsec と、鍵（16進）の相互変換。BIP-173 の bech32 を外部ライブラリなしで実装する。
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GENERATORS = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values) {
  let chk = 1;
  for (const value of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) {
      if ((top >>> i) & 1) chk ^= GENERATORS[i];
    }
  }
  return chk;
}

function hrpExpand(hrp) {
  const out = [];
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

function createChecksum(hrp, data) {
  const mod = polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const out = [];
  for (let p = 0; p < 6; p++) out.push((mod >>> (5 * (5 - p))) & 31);
  return out;
}

function convertBits(data, fromBits, toBits, pad) {
  let acc = 0;
  let bits = 0;
  const out = [];
  const maxValue = (1 << toBits) - 1;
  const maxAcc = (1 << (fromBits + toBits - 1)) - 1;
  for (const value of data) {
    if (value < 0 || value >> fromBits !== 0) throw new Error('bech32: 値が範囲外です');
    acc = ((acc << fromBits) | value) & maxAcc;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      out.push((acc >>> bits) & maxValue);
    }
  }
  if (pad) {
    if (bits > 0) out.push((acc << (toBits - bits)) & maxValue);
  } else if (bits >= fromBits || ((acc << (toBits - bits)) & maxValue) !== 0) {
    throw new Error('bech32: パディングが不正です');
  }
  return out;
}

function encodeBech32(hrp, bytes) {
  const data = convertBits(bytes, 8, 5, true);
  return `${hrp}1${[...data, ...createChecksum(hrp, data)].map((d) => CHARSET[d]).join('')}`;
}

function decodeBech32(text) {
  const str = text.toLowerCase();
  const pos = str.lastIndexOf('1');
  if (pos < 1 || pos + 7 > str.length || str.length > 90) throw new Error('bech32: 形式が不正です');
  const hrp = str.slice(0, pos);
  const data = [];
  for (const ch of str.slice(pos + 1)) {
    const value = CHARSET.indexOf(ch);
    if (value === -1) throw new Error('bech32: 使えない文字があります');
    data.push(value);
  }
  if (polymod([...hrpExpand(hrp), ...data]) !== 1) throw new Error('bech32: チェックサムが合いません');
  return { hrp, data: data.slice(0, -6) };
}

const HEX_KEY = /^[0-9a-f]{64}$/;

export function npubFromHex(hex) {
  if (!HEX_KEY.test(hex)) throw new Error('公開鍵の形式が不正です');
  const bytes = [];
  for (let i = 0; i < 64; i += 2) bytes.push(Number.parseInt(hex.slice(i, i + 2), 16));
  return encodeBech32('npub', bytes);
}

export function hexFromNpub(npub) {
  const { hrp, data } = decodeBech32(npub);
  if (hrp !== 'npub') throw new Error('npub ではありません');
  const bytes = convertBits(data, 5, 8, false);
  if (bytes.length !== 32) throw new Error('npub の長さが不正です');
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// 秘密鍵（16進）を nsec にする。取り込みのテストと、将来の書き出しで使う
export function nsecFromHex(hex) {
  if (!HEX_KEY.test(hex)) throw new Error('秘密鍵の形式が不正です');
  const bytes = [];
  for (let i = 0; i < 64; i += 2) bytes.push(Number.parseInt(hex.slice(i, i + 2), 16));
  return encodeBech32('nsec', bytes);
}

export function hexFromNsec(nsec) {
  const { hrp, data } = decodeBech32(nsec);
  if (hrp !== 'nsec') throw new Error('nsec ではありません');
  const bytes = convertBits(data, 5, 8, false);
  if (bytes.length !== 32) throw new Error('nsec の長さが不正です');
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
}
