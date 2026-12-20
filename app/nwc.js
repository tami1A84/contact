// Nostr Wallet Connect（NIP-47）の支払い（pay_invoice）。接続文字列を受け取り、依頼を送って、ウォレットの返事を待つ。
// 接続文字列の秘密（secret）は、この関数の中で使うだけ。保存も表示もしない（呼び出し側が決める）。
import { isValidEvent } from './events.js';
import { normalizeRelayUrl } from './relay.js';
import { nip04Decrypt, nip04Encrypt } from './nip04.js';
import { publicKeyOf, signWithSecret } from './local-sign.js';

export const PAY_REQUEST_KIND = 23194;
export const PAY_RESPONSE_KIND = 23195;
export const DEFAULT_TIMEOUT_MS = 60_000;

const HEX64 = /^[0-9a-f]{64}$/;
const BOLT11 = /^ln[a-z0-9]+$/i;
const PREFIXES = ['nostr+walletconnect://', 'nostrwalletconnect://'];
const MAX_RELAYS = 5;

export class NwcError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'NwcError';
    this.code = code;
    this.detail = detail;
  }
}

// 接続文字列を読む。形が合わなければ null。秘密を含むので、エラーには中身を出さない
export function parseNwcUri(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  const prefix = PREFIXES.find((p) => text.slice(0, p.length).toLowerCase() === p);
  if (!prefix) return null;
  const rest = text.slice(prefix.length);
  const cut = rest.indexOf('?');
  const walletPubkey = (cut === -1 ? rest : rest.slice(0, cut)).toLowerCase();
  if (!HEX64.test(walletPubkey)) return null;
  const params = new URLSearchParams(cut === -1 ? '' : rest.slice(cut + 1));
  const secret = (params.get('secret') ?? '').toLowerCase();
  if (!HEX64.test(secret)) return null;
  let clientPubkey;
  try {
    clientPubkey = publicKeyOf(secret);
  } catch {
    return null;
  }
  const relays = [...new Set(params.getAll('relay').map(normalizeRelayUrl).filter(Boolean))].slice(0, MAX_RELAYS);
  if (relays.length === 0) return null;
  return { walletPubkey, relays, secret, clientPubkey, lud16: params.get('lud16') || null };
}

// 支払いの依頼（kind 23194）。内容は NIP-04 で暗号化し、接続文字列の秘密で署名する
export async function buildPayInvoiceRequest({ secret, walletPubkey, invoice, createdAt = Math.floor(Date.now() / 1000) }) {
  if (!HEX64.test(walletPubkey)) throw new NwcError('invalid-uri', 'wallet');
  if (typeof invoice !== 'string' || !BOLT11.test(invoice)) throw new NwcError('invalid-invoice');
  const content = await nip04Encrypt(secret, walletPubkey, JSON.stringify({ method: 'pay_invoice', params: { invoice } }));
  return signWithSecret({ kind: PAY_REQUEST_KIND, created_at: createdAt, tags: [['p', walletPubkey]], content }, secret);
}

// 返事が、この依頼へのものかを確かめる（ウォレットの公開鍵、e タグ、p タグ、署名）
function isResponseFor(event, { requestId, walletPubkey, clientPubkey }) {
  if (!event || event.kind !== PAY_RESPONSE_KIND || event.pubkey !== walletPubkey) return false;
  const tags = Array.isArray(event.tags) ? event.tags : [];
  const hasE = tags.some((tag) => tag[0] === 'e' && tag[1] === requestId);
  const hasP = tags.some((tag) => tag[0] === 'p' && tag[1] === clientPubkey);
  return hasE && hasP && isValidEvent(event);
}

// 依頼を送り、返事（kind 23195）を待つ。最初に確かめられた返事を使い、そのほかは捨てる
export function exchangeWithWallet({
  relays,
  request,
  walletPubkey,
  clientPubkey,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  WebSocketImpl = globalThis.WebSocket,
}) {
  if (!Array.isArray(relays) || relays.length === 0) return Promise.reject(new NwcError('relay-unreachable', 'no-relay'));
  return new Promise((resolve, reject) => {
    const subId = `nwc-${Math.random().toString(36).slice(2, 10)}`;
    const sockets = [];
    let finished = false;
    let failedRelays = 0;
    let timer = null;

    const finish = (settle, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      for (const socket of sockets) {
        try {
          if (socket.readyState === 1) socket.send(JSON.stringify(['CLOSE', subId]));
        } catch {
          // 閉じられなくても結果は変わらない
        }
        try {
          socket.close();
        } catch {
          // 同上
        }
      }
      settle(value);
    };

    const relayFailed = (message) => {
      failedRelays += 1;
      if (failedRelays === relays.length) finish(reject, new NwcError('relay-unreachable', message));
    };

    timer = setTimeout(() => finish(reject, new NwcError('timeout')), timeoutMs);
    for (const url of relays) {
      let socket;
      try {
        socket = new WebSocketImpl(url);
      } catch {
        relayFailed('connect-failed');
        continue;
      }
      sockets.push(socket);
      let done = false;
      const doneHere = (message) => {
        if (done) return;
        done = true;
        relayFailed(message);
      };
      socket.onopen = () => {
        try {
          // 返事を受ける窓（REQ）を先に開き、そのあとで依頼（EVENT）を送る
          socket.send(
            JSON.stringify([
              'REQ',
              subId,
              {
                kinds: [PAY_RESPONSE_KIND],
                authors: [walletPubkey],
                '#p': [clientPubkey],
                '#e': [request.id],
                since: request.created_at - 300,
              },
            ]),
          );
          socket.send(JSON.stringify(['EVENT', request]));
        } catch {
          doneHere('send-failed');
        }
      };
      socket.onmessage = (message) => {
        if (finished) return;
        let data;
        try {
          data = JSON.parse(message.data);
        } catch {
          return;
        }
        if (!Array.isArray(data)) return;
        if (data[0] === 'OK' && data[1] === request.id && data[2] === false) {
          doneHere('rejected');
          return;
        }
        if (data[0] === 'EVENT' && data[1] === subId && isResponseFor(data[2], { requestId: request.id, walletPubkey, clientPubkey })) {
          finish(resolve, data[2]);
        }
      };
      socket.onerror = () => doneHere('connection-error');
      socket.onclose = () => doneHere('connection-closed');
    }
  });
}

// ウォレットの返事を読む。エラーの返事は NwcError('wallet-error') にする（コードだけを残す）
export async function readPayResponse(event, { secret, walletPubkey }) {
  let data;
  try {
    data = JSON.parse(await nip04Decrypt(secret, walletPubkey, event.content));
  } catch {
    throw new NwcError('bad-response');
  }
  if (!data || data.result_type !== 'pay_invoice') throw new NwcError('bad-response', 'result-type');
  if (data.error) throw new NwcError('wallet-error', String(data.error.code ?? 'UNKNOWN'));
  const preimage = data.result?.preimage;
  if (typeof preimage !== 'string' || !HEX64.test(preimage.toLowerCase())) throw new NwcError('bad-response', 'preimage');
  return { preimage: preimage.toLowerCase(), feesPaid: Number.isSafeInteger(data.result.fees_paid) ? data.result.fees_paid : null };
}

// 接続文字列のウォレットで請求書を払う。成功なら preimage を返す
export async function payInvoiceWithNwc({ uri, invoice, now = Math.floor(Date.now() / 1000), timeoutMs, WebSocketImpl }) {
  const connection = parseNwcUri(uri);
  if (!connection) throw new NwcError('invalid-uri');
  const request = await buildPayInvoiceRequest({
    secret: connection.secret,
    walletPubkey: connection.walletPubkey,
    invoice,
    createdAt: now,
  });
  const response = await exchangeWithWallet({
    relays: connection.relays,
    request,
    walletPubkey: connection.walletPubkey,
    clientPubkey: connection.clientPubkey,
    timeoutMs,
    WebSocketImpl,
  });
  return readPayResponse(response, { secret: connection.secret, walletPubkey: connection.walletPubkey });
}

