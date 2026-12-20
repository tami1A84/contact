// マイカードの「共有」：追加のリンク（https://…/#/add/<Nostr ID>）を、iPhone の共有シート（AirDrop など）に渡す。
// 受け取った人がリンクを開くと、Nostr ID を入れた追加の画面が出る（add-link.js）。
// 共有シートが使えないとき、または共有ができなかったときは、リンクをコピーする（ガイド：platform.safari。共有は navigator.share()、コピーは navigator.clipboard.writeText()）。
// 共有をやめたときは、何もしない。結果は 'shared' | 'cancelled' | 'copied' | 'failed' のどれか。書き込みは一切しない。
//
// Safari は、タップの中で呼ばれたときだけ共有シートを開く。だから、この関数は、タップの処理から同期で呼ぶこと（最初の await より前に共有を始める）。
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
  try {
    await copy(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

// navigator.share がある環境でだけ関数にする。ない環境（多くのデスクトップのブラウザ）では null
function nativeShare() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (data) => navigator.share(data) : null;
}

function writeClipboard(url) {
  return navigator.clipboard.writeText(url);
}
