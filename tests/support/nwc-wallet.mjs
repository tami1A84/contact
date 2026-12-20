// ウォレット（NWC、NIP-47）の代わり。接続文字列のリレーで支払いの依頼（kind 23194）を受け、NIP-04 で返事（kind 23195）を返す。
// 届いた依頼と、払った請求書を記録する（払いの依頼が、ウォレットのリレーにだけ届いたことを確かめるため）。
// error を渡すと、返事に error を入れて断る（ウォレットが断ったときの画面を確かめるため）。
// delayMs で、返事を遅らせる（送信中の画面を確かめるため）。
import { publicKeyOf, signWithSecret } from '../../app/local-sign.js';
import { nip04Decrypt, nip04Encrypt } from '../../app/nip04.js';

export function nwcWallet({ walletSecret, preimage, error = null, delayMs = 0 }) {
  const wallet = {
    walletPubkey: publicKeyOf(walletSecret),
    requests: [],
    paid: [],
    subs: [],
  };
  wallet.handler = (ws) => {
    ws.onMessage(async (raw) => {
      let message;
      try {
        message = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (message[0] === 'REQ') {
        const [, subId, ...filters] = message;
        wallet.subs.push({ ws, subId, filters });
        ws.send(JSON.stringify(['EOSE', subId]));
        return;
      }
      if (message[0] === 'CLOSE') {
        wallet.subs = wallet.subs.filter((sub) => !(sub.ws === ws && sub.subId === message[1]));
        return;
      }
      if (message[0] !== 'EVENT') return;
      const request = message[1];
      wallet.requests.push(request);
      ws.send(JSON.stringify(['OK', request.id, true, '']));
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      const body = JSON.parse(await nip04Decrypt(walletSecret, request.pubkey, request.content));
      wallet.paid.push(body.params.invoice);
      const result = error
        ? { result_type: 'pay_invoice', error: { code: error, message: 'test refusal' } }
        : { result_type: 'pay_invoice', result: { preimage, fees_paid: 0 } };
      const response = signWithSecret(
        {
          kind: 23195,
          created_at: Math.floor(Date.now() / 1000),
          tags: [
            ['p', request.pubkey],
            ['e', request.id],
          ],
          content: await nip04Encrypt(walletSecret, request.pubkey, JSON.stringify(result)),
        },
        walletSecret,
      );
      for (const sub of wallet.subs) {
        if (!sub.filters.some((filter) => filter['#e']?.includes(request.id))) continue;
        try {
          sub.ws.send(JSON.stringify(['EVENT', sub.subId, response]));
        } catch {
          // 閉じた接続には送らない
        }
      }
    });
  };
  return wallet;
}
