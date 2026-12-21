// 連絡先カードの「ノート」は、Post（www.npost.xyz）のその人のページを開き、その人へのメンションを入れた新規ポストを開く（issue #23、#20）。
// Post は、#/person/<公開鍵>/compose で、その人のページに置き換えてから、本文が「@名前 」の新規ポストを開く（閉じればその人のページ）。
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

// 公開鍵から、Post でその人へのメンションを入れた新規ポストを開く URL を作る。形が合わなければ null
export function postMentionUrl(pubkey, hostname) {
  const person = postPersonUrl(pubkey, hostname);
  return person === null ? null : `${person}/compose`;
}

// ノートのボタン：押し先と、押せるか。公開鍵の形が合わないときは押せない（Zap と同じ見た目にする）
export function noteAction(pubkey) {
  const href = postMentionUrl(pubkey);
  return { href, disabled: href === null };
}
