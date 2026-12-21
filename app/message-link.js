// 連絡先カードの「メッセージ」は、メッセージ（www.nmessage.xyz）のその人との会話を開く（issue #20）。
// メッセージは、会話を #/c/<npub> で開く（16進は受けないので、npub で渡す）。
// メッセージは、サインインしていないときは初回の画面を出し、サインインのあとにこの会話を開く（メッセージ側の決まり）。
import { npubOf } from './format.js';

export const MESSAGE_ORIGIN = 'https://www.nmessage.xyz';

// 公開鍵（16進の64字）から、メッセージのその人との会話の URL を作る。形が合わなければ null
export function messageThreadUrl(pubkey) {
  if (typeof pubkey !== 'string' || !/^[0-9a-f]{64}$/i.test(pubkey)) return null;
  const npub = npubOf(pubkey.toLowerCase());
  if (!npub.startsWith('npub1')) return null;
  return `${MESSAGE_ORIGIN}/#/c/${npub}`;
}

// メッセージのボタン：押し先と、押せるか。公開鍵の形が合わないときは押せない（ノートと同じ）
export function messageAction(pubkey) {
  const href = messageThreadUrl(pubkey);
  return { href, disabled: href === null };
}
