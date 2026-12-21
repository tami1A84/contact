// 連絡先に追加するリンク。開くと、その Nostr ID を入れた追加の画面が出る。書き込みは、「追加」を押したときだけ。
// リンクは本番のドメインを使う（どこで作っても、同じリンクになる）。atwig.xyz で動くときは contact.atwig.xyz（app/origin.js）。
// 鍵がないときに開いたリンクは、同じタブの中だけ覚えておき、鍵ができたときに開く（sessionStorage。Safari のタブとホーム画面のアプリは、保存先が別）。
import { appOrigin } from './origin.js';
import { personKeyFrom } from './person-key.js';

const PENDING_KEY = 'contacts.pending-add';

export function addLinkFor(npub, hostname) {
  return `${appOrigin('contact', hostname)}/#/add/${npub}`;
}

// 覚える。Nostr ID として読めないものは覚えず、覚えていたものも消す
export function rememberPendingAdd(text) {
  try {
    if (personKeyFrom(text)) sessionStorage.setItem(PENDING_KEY, String(text));
    else sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // 保存できなければ、覚えられないだけ（もう一度リンクを開けばよい）
  }
}

// 覚えているものを一度だけ取り出す（取り出したら、覚えていない）
export function takePendingAdd() {
  try {
    const text = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    return text;
  } catch {
    return null;
  }
}
