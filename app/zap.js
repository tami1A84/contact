// Zap（NIP-57）の依頼と、支払いの流れ。署名と支払いは呼び出し側から渡す（鍵・保存・確認の画面は、ここでは扱わない）。
import { isValidEvent } from './events.js';
import { normalizeRelayUrl } from './relay.js';
import { checkAmount, fetchPayParams, requestInvoice } from './lnurl.js';

export const ZAP_REQUEST_KIND = 9734;
export const MAX_COMMENT_CHARS = 200;

const HEX64 = /^[0-9a-f]{64}$/;

export class ZapError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ZapError';
    this.code = code;
  }
}

// sats を msat にする。1 以上の整数で、msat にしても正確に表せる数だけ（それ以外は bad-amount）
export function satsToMsat(sats) {
  if (!Number.isSafeInteger(sats) || sats <= 0 || !Number.isSafeInteger(sats * 1000)) throw new ZapError('bad-amount');
  return sats * 1000;
}

// 金額の欄の文字を sats（数）にする。前後の空白と全角の数字は受ける。数字の並びだけ（符号・小数・単位・区切りは bad-amount）
export function parseSatsInput(text) {
  const ascii = String(text ?? '').trim().replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0));
  if (!/^[0-9]+$/.test(ascii)) throw new ZapError('bad-amount');
  const sats = Number(ascii);
  satsToMsat(sats);
  return sats;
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
// signEvent(template) は署名済みのイベントを返す。pay(pr) は { preimage } を返す。pay が無いときは払わず、請求書を返す（外のウォレットで払う）。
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
  const zapRequestId = zapRequest?.id ?? null;
  if (!pay) return { amountMsat, invoice: pr, paid: false, preimage: null, zapRequestId };
  const payment = await pay(pr);
  return { amountMsat, invoice: pr, paid: true, preimage: payment?.preimage ?? null, zapRequestId };
}

// 払えたかどうか分からない失敗か（返事がない・返事を読めない）。このときは、二重に払わないよう、同じ画面からもう一度送らせない
const UNCERTAIN = new Set(['timeout', 'bad-response', 'webln-no-preimage']);
export const isPaymentUncertain = (error) => UNCERTAIN.has(error?.code);

// 失敗の理由を、画面に出す文にする。facts と、次にできること。秘密や内部の詳しい値は出さない。
const FAILURE_TEXT = Object.freeze({
  'confirm-cancelled': 'Face ID の確認が取り消されたので、送っていません。',
  'bad-amount': '金額が正しくありません。',
  'amount-range': 'この人が受け取れる金額の外です。別の金額を入れてください。',
  'bad-range': 'この人の金額の範囲を読めませんでした。少し待ってから、もう一度お試しください。',
  'bad-address': 'ライトニングアドレスの形が正しくありません。マイカードの情報を確かめてください。',
  'not-pay-endpoint': 'このライトニングアドレスは、支払いを受け取れません。',
  network: 'この人のライトニングの窓口に届きませんでした。通信を確かめて、もう一度お試しください。',
  http: 'この人のライトニングの窓口が、応答しませんでした。少し待ってから、もう一度お試しください。',
  service: 'この人のライトニングの窓口が、支払いを断りました。',
  'bad-json': 'この人のライトニングの窓口の返事を読めませんでした。少し待ってから、もう一度お試しください。',
  'bad-callback': 'この人のライトニングの窓口の返事が正しくありません。',
  'bad-invoice': '請求書を受け取れませんでした。もう一度お試しください。',
  'invoice-amount': '請求書の金額が、入れた金額と違います。払っていません。',
  'invalid-invoice': '請求書を受け取れませんでした。もう一度お試しください。',
  'bad-zap-request': 'Zap の依頼を作れませんでした。もう一度お試しください。',
  'no-relay': '相手に届けるリレーが分かりませんでした。もう一度お試しください。',
  'comment-too-long': 'ひとことは200文字までです。短くしてください。',
  'bad-pubkey': '相手の公開鍵が正しくありません。',
  'invalid-uri': 'ウォレットの接続情報の形が違います。マイカードの編集で、接続し直してください。',
  'relay-unreachable': 'ウォレットのリレーに届きませんでした。通信を確かめて、もう一度お試しください。',
  rejected: 'ウォレットのリレーが、支払いの依頼を受け付けませんでした。',
  timeout: 'ウォレットから返事がありませんでした。払えたかどうかは、ウォレットで確かめてください。',
  'wallet-error': 'ウォレットが支払いを断りました。残高とウォレットの設定を確かめてください。',
  'bad-response': 'ウォレットの返事を確かめられませんでした。払えたかどうかは、ウォレットで確かめてください。',
  'webln-missing': 'ブラウザのウォレットが見つかりませんでした。',
  'webln-no-preimage': 'ブラウザのウォレットから、支払いの確認が返りませんでした。払えたかどうかは、ウォレットで確かめてください。',
});

const DEFAULT_FAILURE = 'Zap を送れませんでした。もう一度お試しください。';

export function zapFailureText(error) {
  // WebAuthn の確認を取り消した（Face ID を閉じた・拒否した）ときは、送っていないことを伝える
  if (error?.name === 'NotAllowedError') return FAILURE_TEXT['confirm-cancelled'];
  // 拡張機能か署名アプリが署名しなかった（signer.js）
  if (error?.name === 'SignerError') return error.message;
  const code = typeof error?.code === 'string' ? error.code : '';
  return Object.hasOwn(FAILURE_TEXT, code) ? FAILURE_TEXT[code] : DEFAULT_FAILURE;
}
