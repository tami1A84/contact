// Zap（NIP-57）の依頼と、支払いの流れ。署名と支払いは呼び出し側から渡す（鍵・保存・確認の画面は、ここでは扱わない）。
import { isValidEvent } from './events.js';
import { normalizeRelayUrl } from './relay.js';
import { checkAmount, fetchPayParams, requestInvoice } from './lnurl.js';

export const ZAP_REQUEST_KIND = 9734;
export const MAX_COMMENT_CHARS = 200;
export const SATS_PRESETS = Object.freeze([21, 100, 500, 1000]);

const HEX64 = /^[0-9a-f]{64}$/;

export class ZapError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ZapError';
    this.code = code;
  }
}

export function satsToMsat(sats) {
  if (!Number.isSafeInteger(sats) || sats <= 0) throw new ZapError('bad-amount');
  return sats * 1000;
}

// 依頼の下書き（未署名）。タグは NIP-57 のとおり、p・amount・relays。内容は任意の一言
export function buildZapRequestTemplate({ senderPubkey, recipientPubkey, amountMsat, relays, comment = '', createdAt = Math.floor(Date.now() / 1000) }) {
  if (!HEX64.test(senderPubkey) || !HEX64.test(recipientPubkey)) throw new ZapError('bad-pubkey');
  const urls = [...new Set((relays ?? []).map(normalizeRelayUrl).filter(Boolean))];
  if (urls.length === 0) throw new ZapError('no-relay');
  const text = String(comment ?? '').trim();
  if (Array.from(text).length > MAX_COMMENT_CHARS) throw new ZapError('comment-too-long');
  return {
    kind: ZAP_REQUEST_KIND,
    created_at: createdAt,
    pubkey: senderPubkey,
    tags: [
      ['p', recipientPubkey],
      ['amount', String(amountMsat)],
      ['relays', ...urls],
    ],
    content: text,
  };
}

// 支払いの経路：NWC があれば NWC、なければブラウザの WebLN、どちらもなければ請求書を見せる
export function choosePaymentPath({ hasNwc, hasWebln }) {
  if (hasNwc) return 'nwc';
  if (hasWebln) return 'webln';
  return 'invoice';
}

// 送る：金額の範囲を確かめ、依頼（kind 9734）に署名し、請求書を受け取り、pay で支払う。
// signEvent(template) は署名済みのイベントを返す。pay(pr) は { preimage } を返す。
export async function sendZap({
  recipientLud16,
  recipientPubkey,
  senderPubkey,
  sats,
  comment = '',
  relays,
  signEvent,
  pay,
  fetchImpl = globalThis.fetch,
  now = Math.floor(Date.now() / 1000),
}) {
  const amountMsat = satsToMsat(sats);
  const params = await fetchPayParams(recipientLud16, { fetchImpl });
  checkAmount(amountMsat, params);

  let zapRequest = null;
  let lnurlComment = '';
  if (params.allowsNostr) {
    const template = buildZapRequestTemplate({ senderPubkey, recipientPubkey, amountMsat, relays, comment, createdAt: now });
    zapRequest = await signEvent(template);
    if (!isValidEvent(zapRequest) || zapRequest.kind !== ZAP_REQUEST_KIND) throw new ZapError('bad-zap-request');
  } else if (comment && params.commentAllowed > 0 && Array.from(comment).length <= params.commentAllowed) {
    lnurlComment = comment;
  }

  const { pr } = await requestInvoice({ params, amountMsat, zapRequest, comment: lnurlComment, fetchImpl });
  const payment = await pay(pr);
  return { amountMsat, preimage: payment?.preimage ?? null, zapRequestId: zapRequest?.id ?? null };
}
