// ブラウザのウォレット（WebLN）。ウォレットの拡張が入っているときだけ使う。鍵は扱わない。
const PREIMAGE = /^[0-9a-f]{64}$/i;

const weblnError = (code) => Object.assign(new Error(code), { code });

export function weblnAvailable(win = globalThis.window) {
  return typeof win?.webln?.sendPayment === 'function';
}

// 請求書を払う。返事の preimage が形どおりでなければ失敗にする
export async function payWithWebln(pr, win = globalThis.window) {
  const webln = win?.webln;
  if (typeof webln?.sendPayment !== 'function') throw weblnError('webln-missing');
  if (typeof webln.enable === 'function') await webln.enable();
  const result = await webln.sendPayment(pr);
  const preimage = typeof result?.preimage === 'string' && PREIMAGE.test(result.preimage) ? result.preimage.toLowerCase() : null;
  if (!preimage) throw weblnError('webln-no-preimage');
  return { preimage };
}
