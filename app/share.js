// マイカードの「共有」：Nostr ID（npub）を、iPhone の共有シート（AirDrop など）に渡す。
// 共有シートが使えないとき、または共有ができなかったときは、コピーする（ガイド：platform.safari。共有は navigator.share()、コピーは navigator.clipboard.writeText()）。
// 共有をやめたときは、何もしない。結果は 'shared' | 'cancelled' | 'copied' | 'failed' のどれか。書き込みは一切しない。
//
// Safari は、タップの中で呼ばれたときだけ共有シートを開く。だから、この関数は、タップの処理から同期で呼ぶこと（最初の await より前に共有を始める）。
export async function shareOrCopy(text, { share = nativeShare(), copy = writeClipboard } = {}) {
  if (share) {
    try {
      await share({ text });
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
      // 共有できなかった（許可がない、など）ときは、コピーに回す
    }
  }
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
