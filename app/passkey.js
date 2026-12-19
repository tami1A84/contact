// Nosskey（パスキー）の操作をまとめる。画面は、ここの関数の結果だけを使う（flow.passkey-signin）。
// 直接モード（createNostrKey）で鍵を作る。秘密鍵の値は、ここから外に出さない。
import { NosskeyManager, hexToBytes } from './vendor/nostr.js';

// パスキーの名前（iCloudキーチェーンの一覧に出る）。SDKの初期値（user@example.com）は使わない
const PASSKEY_USER = { name: '連絡先', displayName: '連絡先' };
const IP_ADDRESS = /^\d+(\.\d+){3}$/;

// rpIdはアプリのドメインに固定する。今は実行している場所のホスト名を使う（IPアドレスではパスキーを作れない）
const RP_ID = location.hostname;

let manager = null;
function nosskey() {
  // キャッシュは60秒。続けて行う操作では、Face IDの確認を1回で済ませる
  manager ??= new NosskeyManager({
    cacheOptions: { enabled: true, timeoutMs: 60000 },
    prfOptions: { rpId: RP_ID, userVerification: 'required', residentKey: 'required', requireResidentKey: true },
  });
  return manager;
}

// 端末に残っている鍵（確認なし）。一覧を開くときにFace IDは求めない
export function rememberedKeyInfo() {
  return nosskey().getCurrentKeyInfo();
}

// 初回の確認。isPrfSupported() は、パスキーが1つもない端末では false になるため使わない
// （新しく始める人を止めてしまう。probe で確認）。iOS 18 未満は、作るか開くときに分かる
export async function passkeySupport() {
  if (!window.isSecureContext || IP_ADDRESS.test(RP_ID) || RP_ID.includes(':')) return 'insecure';
  if (!window.PublicKeyCredential || !navigator.credentials) return 'unsupported';
  try {
    const capabilities = await PublicKeyCredential.getClientCapabilities?.();
    if (capabilities?.['extension:prf'] === false) return 'unsupported';
  } catch {
    // 対応の一覧が取れなくても、実際に作る・開くときの結果で伝える
  }
  return 'ok';
}

// 新しく始める：パスキーを作り、その場で鍵を導出する（作ったときのPRFを使い、2回目の確認はない）
export async function createAccount() {
  const credentialId = await nosskey().createPasskey({ user: PASSKEY_USER });
  const keyInfo = await nosskey().createNostrKey(credentialId);
  nosskey().setCurrentKeyInfo(keyInfo);
  return keyInfo;
}

// ログイン：結果（restored / ambiguous / unknown）だけを返す。current への保存は呼び出し側が決める
export function signIn() {
  return nosskey().loginWithPasskey();
}

export function useAccount(keyInfo) {
  nosskey().setCurrentKeyInfo(keyInfo);
  return keyInfo;
}

// この端末に情報がないパスキーで開く。引数のIDを必ず渡す（省略すると、どのパスキーでもよくなる）
export async function openWithPasskey(credentialId) {
  const keyInfo = await nosskey().createNostrKey(hexToBytes(credentialId));
  nosskey().setCurrentKeyInfo(keyInfo);
  return keyInfo;
}
