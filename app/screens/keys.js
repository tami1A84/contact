// 鍵とセキュリティ（マイカード › 鍵とセキュリティ）。秘密鍵という言葉と、16進の公開鍵は、ここにだけ出す（ガイド）
import { el, icon } from '../dom.js';
import { glassCircle, nav, sheet } from '../components.js';
import { copyField } from './card.js';
import * as keys from '../keys.js';
import * as passkey from '../passkey.js';
import { otherPubkey } from '../signer.js';

function row(title, onclick, destructive = false) {
  return el(
    'button',
    { class: destructive ? 'cell cell--destructive' : 'cell', type: 'button', onclick },
    el('span', { class: 'cell__title', text: title }),
    icon('chevron', 'icon--chevron'),
  );
}

// 取り込みのシートとバックアップのシートは、初回の画面（既存のキーではじめる）からも使う
export function importSheet({ busy, notice }) {
  const input = el('input', {
    type: 'password',
    class: 'keys-input',
    'aria-label': '秘密鍵',
    placeholder: 'nsec… または16進数',
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    disabled: busy,
  });
  return sheet(
    { labelledBy: 'sheet-title', oncancel: keys.closeSheet },
    el('h2', { id: 'sheet-title', class: 'sheet__title', text: '秘密鍵を取り込む' }),
    input,
    notice ? el('p', { class: 'sheet__notice', role: 'status', text: notice }) : null,
    el(
      'div',
      { class: 'sheet__actions' },
      el('button', {
        class: 'button button--primary',
        type: 'button',
        disabled: busy,
        text: busy ? 'パスキーで確認しています…' : 'パスキーで取り込む',
        onclick: () => {
          const value = input.value;
          input.value = '';
          keys.importSecret(value);
        },
      }),
      el('button', { class: 'button button--text', type: 'button', disabled: busy, onclick: keys.closeSheet, text: 'やめる' }),
    ),
  );
}

export function backupSheet({ saved, notice }) {
  return sheet(
    { labelledBy: 'sheet-title', oncancel: keys.closeSheet },
    el('h2', { id: 'sheet-title', class: 'sheet__title', text: 'バックアップを保存' }),
    el('p', {
      class: 'sheet__text',
      text: '機種変更のときや、この端末の情報が消えたときに、この鍵を戻すためのファイルです。保存してください。',
    }),
    el('p', {
      class: 'sheet__text',
      text: saved ? '保存しました。「完了」で、この鍵のアカウントに入ります。' : 'ファイルを保存すると、「完了」を押せます。',
    }),
    notice ? el('p', { class: 'sheet__notice', role: 'status', text: notice }) : null,
    el(
      'div',
      { class: 'sheet__actions' },
      el('button', { class: 'button button--primary', type: 'button', onclick: keys.saveImportBackup, text: 'バックアップを保存' }),
      el('button', { class: 'button button--text', type: 'button', disabled: !saved, onclick: keys.completeImport, text: '完了' }),
      el('button', { class: 'button button--text', type: 'button', onclick: keys.closeSheet, text: 'やめる' }),
    ),
  );
}

function deleteSheet(keyInfo) {
  const wrapped = Boolean(keyInfo?.wrapped);
  return sheet(
    { labelledBy: 'sheet-title', oncancel: keys.closeSheet },
    el('h2', { id: 'sheet-title', class: 'sheet__title', text: 'この端末から削除しますか' }),
    el('p', {
      class: 'sheet__text',
      text: wrapped
        ? 'この鍵は、取り込んだものです。この端末から消すと、バックアップのファイルがないと戻せません。先にバックアップを保存してください。'
        : 'この端末から、このアカウントの情報を消します。パスキーは消えないので、同じパスキーでまた開けます。',
    }),
    el(
      'div',
      { class: 'sheet__actions' },
      el('button', {
        class: 'button button--text button--destructive',
        type: 'button',
        onclick: keys.confirmDelete,
        text: 'アカウントを削除',
      }),
      wrapped
        ? el('button', { class: 'button button--text', type: 'button', onclick: keys.saveAccountBackup, text: 'バックアップを保存' })
        : null,
      el('button', { class: 'button button--text', type: 'button', onclick: keys.closeSheet, text: 'やめる' }),
    ),
  );
}

// 秘密鍵の書き出し：警告を出し、Face IDで確認してから表示する。表示は等幅で、コピーと閉じるだけ（ガイド）
function exportSheet({ step, busy, notice, secret }) {
  if (step === 'shown' && secret) {
    return sheet(
      { labelledBy: 'sheet-title', oncancel: keys.closeSheet },
      el('h2', { id: 'sheet-title', class: 'sheet__title', text: '秘密鍵' }),
      el('p', {
        class: 'sheet__text',
        text: 'この文字列が、このアカウントの秘密鍵です。安全な場所に保管してください。画面を離れると、表示は消えます。',
      }),
      el('p', { class: 'keys-secret', text: secret }),
      notice ? el('p', { class: 'sheet__notice', role: 'status', text: notice }) : null,
      el(
        'div',
        { class: 'sheet__actions' },
        el('button', { class: 'button button--primary', type: 'button', onclick: keys.copySecret, text: 'コピー' }),
        el('button', { class: 'button button--text', type: 'button', onclick: keys.closeSheet, text: '閉じる' }),
      ),
    );
  }
  return sheet(
    { labelledBy: 'sheet-title', oncancel: keys.closeSheet },
    el('h2', { id: 'sheet-title', class: 'sheet__title', text: '秘密鍵を書き出しますか' }),
    el('p', {
      class: 'sheet__text',
      text: '秘密鍵を知った人は、このアカウントを自分のものとして使えます。人に見せたり、メッセージやメモに貼ったりしないでください。',
    }),
    el('p', { class: 'sheet__text', text: '表示する前に、Face IDで確認します。' }),
    notice ? el('p', { class: 'sheet__notice', role: 'status', text: notice }) : null,
    el(
      'div',
      { class: 'sheet__actions' },
      el('button', {
        class: 'button button--primary',
        type: 'button',
        disabled: busy,
        text: busy ? 'Face IDで確認しています…' : 'Face IDで確認して表示',
        onclick: keys.revealSecret,
      }),
      el('button', { class: 'button button--text', type: 'button', disabled: busy, onclick: keys.closeSheet, text: 'やめる' }),
    ),
  );
}

export function keysScreen(state) {
  const keyInfo = passkey.currentKeyInfo();
  const { sheet: open, busy, notice, pending, saved, exportStep } = state.keys;
  let sheetNode = null;
  if (open === 'import') sheetNode = importSheet({ busy, notice });
  if (open === 'backup' && pending) sheetNode = backupSheet({ saved, notice });
  if (open === 'delete') sheetNode = deleteSheet(keyInfo);
  if (open === 'export' && keyInfo) sheetNode = exportSheet({ step: exportStep, busy, notice, secret: keys.shownSecret() });

  // 隠した入り口（signer.js）から入っているときは、秘密鍵がこの端末にないので、サインアウトだけ
  const elsewhere = otherPubkey() !== null;
  const rows = elsewhere ? [row('サインアウト', keys.logoutNow)] : [row('秘密鍵を取り込む', keys.openImport)];
  if (keyInfo) {
    rows.push(row('バックアップを保存', keys.saveAccountBackup));
    rows.push(row('秘密鍵を書き出す', keys.openExport));
    rows.push(row('サインアウト', keys.logoutNow));
    rows.push(row('この端末からアカウントを削除', keys.openDelete, true));
  }
  return {
    bodyClass: 'screen screen--grouped',
    nodes: [
      nav({ start: glassCircle({ icon: 'back', label: 'マイカード', href: '#/me' }), title: '鍵とセキュリティ' }),
      el(
        'main',
        { class: 'page-grouped column' },
        copyField('公開鍵（16進）', state.me.pubkey, state.me.pubkey),
        el('section', { class: 'keys-list' }, ...rows),
        elsewhere
          ? null
          : el('p', { class: 'keys-note', text: '秘密鍵は、この端末の外に送りません。取り込んだ鍵は、パスキーで暗号化してこの端末に保存します。' }),
      ),
      sheetNode,
    ].filter(Boolean),
  };
}
