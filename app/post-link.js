// 連絡先カードの「ノート」は、Post（www.npost.xyz）のその人のページを開く（issue #23）。
// Post は、人のページを #/person/<公開鍵（16進の64字）> で開く。npub は受けないので、16進で渡す。
// Post は、サインインしていないときは初回の画面に送る（Post 側の決まり）。
// atwig.xyz で動くときは post.atwig.xyz を開く（app/origin.js）。
import { appOrigin } from './origin.js';

export const POST_ORIGIN = 'https://www.npost.xyz';

// 公開鍵（16進の64字）から、Post のその人のページの URL を作る。形が合わなければ null
export function postPersonUrl(pubkey, hostname) {
  if (typeof pubkey !== 'string' || !/^[0-9a-f]{64}$/i.test(pubkey)) return null;
  return `${appOrigin('post', hostname)}/#/person/${pubkey.toLowerCase()}`;
}

// ノートのボタン：押し先と、押せるか。公開鍵の形が合わないときは押せない（Zap と同じ見た目にする）
export function noteAction(pubkey) {
  const href = postPersonUrl(pubkey);
  return { href, disabled: href === null };
}
