// 鍵とセキュリティ（マイカード › 鍵とセキュリティ）。ログアウト、この端末からの削除、既存の秘密鍵の取り込み。
// 取り込みは、バックアップを保存するまで完了にしない（ガイド）。取り込むまで、鍵はこの端末に残らない。
// 秘密鍵の文字は、読んだあとすぐに捨てる（画面にも状態にも残さない）。
import { getState, setState } from './store.js';
import * as passkey from './passkey.js';
import { parseSecret } from './secret.js';
import { syncAccount } from './sync.js';

export const TEXT = {
  format: '秘密鍵の形ではありません。nsec で始まる文字、または64文字の16進数を貼り付けてください',
  duplicate: 'この鍵は、この端末にもうあります。そのアカウントで開いてください',
  importFailed: '取り込めませんでした。もう一度お試しください',
  cancelled: 'パスキーの確認が取り消されました',
  unsupported: 'このiPhoneでは使えません。iOS 18以降が必要です',
};

const CLOSED = Object.freeze({ sheet: null, busy: false, notice: '', pending: null, saved: false });

function patchKeys(patch) {
  setState({ keys: { ...getState().keys, ...patch } });
}

// この端末で、誰も開いていない状態に戻す（一覧の中身も消す）
function leaveAccount() {
  setState({ me: null, contacts: [], people: [], lists: [], sync: { status: 'idle' }, keys: CLOSED });
  location.hash = '#/welcome';
}

function describe(error) {
  if (String(error?.message ?? '').includes('PRF secret not available')) return TEXT.unsupported;
  if (error?.name === 'NotAllowedError' || error?.name === 'AbortError') return TEXT.cancelled;
  return TEXT.importFailed;
}

// バックアップのファイル（JSON）。wrap の暗号化された nsec を含む。パスキーがないと開けない
function downloadBackup(keyInfo) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(keyInfo, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `contact-backup-${keyInfo.pubkey.slice(0, 8)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function openImport() {
  patchKeys({ ...CLOSED, sheet: 'import' });
}

export function openDelete() {
  patchKeys({ ...CLOSED, sheet: 'delete' });
}

// シートを閉じる。取り込みの途中なら、まだ何も残っていないので、そのまま捨てる
export function closeSheet() {
  patchKeys({ ...CLOSED });
}

export function logoutNow() {
  passkey.logout();
  leaveAccount();
}

// 貼り付けられた秘密鍵を、新しいパスキーで包む。完了は、バックアップを保存してから
export function importSecret(text) {
  if (getState().keys.busy) return;
  const secret = parseSecret(text);
  if (!secret) {
    patchKeys({ notice: TEXT.format });
    return;
  }
  if (passkey.hasAccount(secret.pubkey) || passkey.currentKeyInfo()?.pubkey === secret.pubkey) {
    secret.bytes.fill(0);
    patchKeys({ notice: TEXT.duplicate });
    return;
  }
  // WebAuthn は、クリックの中で直接呼ぶ（await より前に）
  patchKeys({ busy: true, notice: '' });
  passkey.importWithNewPasskey(secret.bytes).then(
    (keyInfo) => patchKeys({ busy: false, sheet: 'backup', pending: keyInfo, saved: false }),
    (error) => patchKeys({ busy: false, notice: describe(error) }),
  );
}

export function saveImportBackup() {
  const { pending } = getState().keys;
  if (!pending) return;
  downloadBackup(pending);
  patchKeys({ saved: true });
}

// バックアップを保存したあとだけ、取り込んだ鍵を今のアカウントにして一覧へ
export function completeImport() {
  const { pending, saved } = getState().keys;
  if (!pending || !saved) return;
  passkey.useAccount(pending);
  setState({ me: { pubkey: pending.pubkey, name: '' }, keys: CLOSED });
  syncAccount();
  location.hash = '#/lists';
}

// 今のアカウントのバックアップを保存する（取り込んだ鍵・wrap で包んだ鍵）
export function saveAccountBackup() {
  const keyInfo = passkey.currentKeyInfo();
  if (keyInfo) downloadBackup(passkey.backupOf(keyInfo));
}

// この端末からアカウントを消す。パスキーは消えない。取り込んだ鍵は、バックアップがないと戻せない
export function confirmDelete() {
  const keyInfo = passkey.currentKeyInfo();
  if (keyInfo) passkey.forgetAccount(keyInfo);
  leaveAccount();
}
