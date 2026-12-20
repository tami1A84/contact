// マイカードの「共有」：追加のリンク（https://…/#/add/<Nostr ID>）を、iPhone の共有シート（AirDrop など）に渡す。
// 受け取った人がリンクを開くと、Nostr ID を入れた追加の画面が出る（add-link.js）。
// 共有シートが使えないとき、または共有ができなかったときは、リンクをコピーする（ガイド：platform.safari。共有は navigator.share()、コピーは navigator.clipboard.writeText()）。
// 連絡先カードの「共有」は、共有シートを使わず、Nostr ID（npub）の文字列をコピーするだけ（copyText。オーナーの依頼、issue #22）。
// 共有をやめたときは、何もしない。結果は 'shared' | 'cancelled' | 'copied' | 'failed' のどれか。書き込みは一切しない。
//
// Safari は、タップの中で呼ばれたときだけ共有シートを開く、クリップボードへの書き込みも同じ。だから、この関数は、タップの処理から同期で呼ぶこと（最初の await より前に共有かコピーを始める）。
export async function shareOrCopy(url, { share = nativeShare(), copy = writeClipboard } = {}) {
  if (share) {
    try {
      await share({ url });
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
      // 共有できなかった（許可がない、など）ときは、コピーに回す
    }
  }
  return copyText(url, { copy });
}

// 文字列をコピーするだけ（共有シートは使わない）。連絡先カードでは npub を渡す。結果は 'copied' | 'failed'。コピーは、この関数に入った時点で同期に始まる
export async function copyText(text, { copy = writeClipboard } = {}) {
  try {
    await copy(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

// navigator.share がある環境でだけ関数にする。ない環境（多くのデスクトップのブラウザ）では null
function nativeShare() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (data) => navigator.share(data) : null;
}

function writeClipboard(text) {
  return navigator.clipboard.writeText(text);
}
