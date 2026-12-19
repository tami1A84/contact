// 初回の画面の流れ（flow.passkey-signin）。鍵の操作は passkey.js、見た目は screens/welcome.js。
// WebAuthnは、クリックの中で直接呼ぶ（await を挟むと、Safariが操作として認めないことがあるため）。
import { getState, setState } from './store.js';
import * as passkey from './passkey.js';
import { parseBackup } from './backup.js';
import { syncAccount } from './sync.js';
import { replaceHash } from './history.js';
import { openImport } from './keys.js';

export const TEXT = {
  unsupported: 'このiPhoneでは使えません。iOS 18以降が必要です',
  insecure: 'パスキーは、https でつないだときだけ使えます',
  createFailed: 'パスキーを作れませんでした',
  createOnlyHere: 'パスキーは、本番のアドレスでだけ作れます',
  loginFailed: 'パスキーで確認できませんでした',
  openFailed: 'パスキーで開けませんでした',
  failed: 'うまくいきませんでした。もう一度お試しください',
  backupFormat: 'バックアップのファイルを読めませんでした',
  backupCredential: 'このバックアップは、このパスキーのものではありません',
};

function patchSignin(patch) {
  setState({ signin: { ...getState().signin, ...patch } });
}

// 鍵が決まったら、一覧へ。画面の状態はここで戻す
function enter(keyInfo) {
  patchSignin({ busy: false, notice: '', choice: null });
  setState({ me: { pubkey: keyInfo.pubkey, name: keyInfo.username ?? '' } });
  syncAccount();
  // 初回の画面は残さない（一覧から左スワイプすると、初回の画面へ戻ってしまうため）
  replaceHash('#/lists', 'none');
}

function describe(error, fallback) {
  if (error?.message === passkey.NOT_HERE) return TEXT.createOnlyHere;
  if (String(error?.message ?? '').includes('PRF secret not available')) return TEXT.unsupported;
  if (error?.name === 'NotAllowedError' || error?.name === 'AbortError') return fallback;
  return TEXT.failed;
}

// 処理の枠：処理中は二重に動かさず、失敗は通知に出す。task は同期の部分でパスキーを呼ぶ
async function attempt(fallback, task) {
  if (getState().signin.busy) return;
  patchSignin({ busy: true, notice: '' });
  try {
    await task();
  } catch (error) {
    patchSignin({ notice: describe(error, fallback) });
  } finally {
    patchSignin({ busy: false });
  }
}

export async function checkSupport() {
  patchSignin({ support: await passkey.passkeySupport() });
}

// 残っている鍵があれば、確認なしで一覧へ入れる（起動時）
export function rememberedMe() {
  const keyInfo = passkey.rememberedKeyInfo();
  return keyInfo ? { pubkey: keyInfo.pubkey, name: keyInfo.username ?? '' } : null;
}

export function startWithNewPasskey() {
  // 作れない場所（本番のドメインと localhost 以外）では、パスキーを作る前に止める
  if (!passkey.canCreateHere()) return patchSignin({ notice: TEXT.createOnlyHere });
  return attempt(TEXT.createFailed, async () => {
    enter(await passkey.createAccount());
  });
}

// 既存の鍵ではじめる：鍵とセキュリティと同じ取り込みのシートを開く（完了は、バックアップを保存してから）。
// 作れない場所では、シートを開く前に止める（取り込んでも、パスキーは作れないため）
export function startWithExistingKey() {
  if (!passkey.canCreateHere()) return patchSignin({ notice: TEXT.createOnlyHere });
  return openImport();
}

export function signInWithPasskey() {
  return attempt(TEXT.loginFailed, async () => {
    const result = await passkey.signIn();
    // 端末に残っている鍵で入るときも、今の鍵にしてから入る（ログアウト後の再ログインで、今の鍵が残るように）
    if (result.status === 'restored') return enter(passkey.useAccount(result.keyInfo));
    if (result.status === 'ambiguous') {
      return patchSignin({ choice: { kind: 'ambiguous', candidates: result.candidates } });
    }
    return patchSignin({ choice: { kind: 'unknown', credentialId: result.credentialId, step: 'ask' } });
  });
}

// ambiguous のシートで選んだ行
export function chooseAccount(keyInfo) {
  passkey.useAccount(keyInfo);
  enter(keyInfo);
}

// unknown：「このパスキーで開く」を押したら、確認の文を出してから開く
export function askToOpen() {
  const { choice } = getState().signin;
  if (choice?.kind === 'unknown') patchSignin({ choice: { ...choice, step: 'confirm' }, notice: '' });
}

export function openUnknown() {
  const { choice } = getState().signin;
  if (choice?.kind !== 'unknown') return undefined;
  return attempt(TEXT.openFailed, async () => {
    enter(await passkey.openWithPasskey(choice.credentialId));
  });
}

// unknown：バックアップのファイルから戻す（同じパスキーのものだけ）
export function restoreFromBackup(file) {
  const { choice } = getState().signin;
  if (choice?.kind !== 'unknown') return undefined;
  return attempt(TEXT.backupFormat, async () => {
    const result = parseBackup(await file.text(), choice.credentialId);
    if (result.error === 'credential') return patchSignin({ notice: TEXT.backupCredential });
    if (result.error) return patchSignin({ notice: TEXT.backupFormat });
    enter(passkey.useAccount(result.keyInfo));
  });
}

export function dismiss() {
  patchSignin({ choice: null, notice: '' });
}
