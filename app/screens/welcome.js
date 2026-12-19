// 初回の画面：アプリ名、主ボタン「パスキーで始める」、テキストボタン「パスキーでログイン」「既存のキーではじめる」（flow.passkey-signin）。
// 「既存のキーではじめる」は、鍵とセキュリティと同じ取り込みのシートを開く（オーナーの依頼、2026-12-19）
import { el, icon } from '../dom.js';
import { avatar, sheet } from '../components.js';
import { cleanLine, displayName } from '../format.js';
import { backupSheet, importSheet } from './keys.js';
import {
  TEXT,
  askToOpen,
  chooseAccount,
  dismiss,
  openUnknown,
  restoreFromBackup,
  signInWithPasskey,
  startWithExistingKey,
  startWithNewPasskey,
} from '../signin.js';

const UNAVAILABLE = { unsupported: TEXT.unsupported, insecure: TEXT.insecure };
const DERIVE_NOTE = '以前、別の鍵を取り込んで使っていた場合は、別のアカウントになります';

function ambiguousSheet(choice, busy) {
  return sheet(
    { labelledBy: 'sheet-title', oncancel: dismiss },
    el('h2', { id: 'sheet-title', class: 'sheet__title', text: 'どのアカウントで開きますか' }),
    el(
      'div',
      { class: 'sheet__list' },
      choice.candidates.map((keyInfo) => {
        const profile = { pubkey: keyInfo.pubkey, name: keyInfo.username };
        // 名前がないときは、省略したNostr IDを控えめに出す（foundation.identity）
        const named = Boolean(cleanLine(keyInfo.username));
        return el(
          'button',
          { class: 'sheet__row', type: 'button', disabled: busy, onclick: () => chooseAccount(keyInfo) },
          avatar(profile, { size: 'row' }),
          el('span', { class: named ? 'sheet__name' : 'sheet__name sheet__name--id', text: displayName(profile) }),
          icon('chevron', 'icon--chevron'),
        );
      }),
    ),
    el('button', { class: 'button button--text', type: 'button', onclick: dismiss, text: 'やめる' }),
  );
}

function unknownSheet(choice, busy, notice) {
  const note = notice ? el('p', { class: 'sheet__notice', role: 'status', text: notice }) : null;
  if (choice.step === 'confirm') {
    return sheet(
      { labelledBy: 'sheet-title', oncancel: dismiss },
      el('h2', { id: 'sheet-title', class: 'sheet__title', text: 'このパスキーで開きますか' }),
      el('p', { class: 'sheet__text', text: DERIVE_NOTE }),
      note,
      el(
        'div',
        { class: 'sheet__actions' },
        el('button', { class: 'button button--primary', type: 'button', disabled: busy, onclick: openUnknown, text: '開く' }),
        el('button', { class: 'button button--text', type: 'button', onclick: dismiss, text: 'やめる' }),
      ),
    );
  }
  // 「バックアップから復元」は、隠したファイル入力を開く
  const fileInput = el('input', {
    type: 'file',
    accept: 'application/json,.json',
    hidden: true,
    onchange: (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) restoreFromBackup(file);
    },
  });
  return sheet(
    { labelledBy: 'sheet-title', oncancel: dismiss },
    el('h2', { id: 'sheet-title', class: 'sheet__title', text: 'この端末にはアカウントの情報がありません' }),
    note,
    el(
      'div',
      { class: 'sheet__actions' },
      el('button', { class: 'button button--primary', type: 'button', disabled: busy, onclick: askToOpen, text: 'このパスキーで開く' }),
      el('button', { class: 'button button--text', type: 'button', disabled: busy, onclick: () => fileInput.click(), text: 'バックアップから復元' }),
      fileInput,
      el('button', { class: 'button button--text', type: 'button', onclick: dismiss, text: 'やめる' }),
    ),
  );
}

// 既存のキーではじめるときの取り込みのシート。バックアップを保存するまで「完了」は押せない（鍵とセキュリティと同じ）
function keySheet(keys) {
  if (keys.sheet === 'import') return importSheet(keys);
  if (keys.sheet === 'backup' && keys.pending) return backupSheet(keys);
  return null;
}

export function welcomeScreen(state) {
  const { signin, keys } = state;
  const unavailable = UNAVAILABLE[signin.support];
  const sheetNode = signin.choice
    ? signin.choice.kind === 'ambiguous'
      ? ambiguousSheet(signin.choice, signin.busy)
      : unknownSheet(signin.choice, signin.busy, signin.notice)
    : keySheet(keys);
  return {
    bodyClass: 'screen screen--plain',
    nodes: [
      el(
        'main',
        { class: 'welcome' },
        el('h1', { class: 'welcome__title', text: '連絡先' }),
        unavailable
          ? el('p', { class: 'welcome__notice', role: 'status', text: unavailable })
          : el(
              'div',
              { class: 'welcome__actions' },
              el('button', {
                class: 'button button--primary',
                type: 'button',
                disabled: signin.busy,
                onclick: startWithNewPasskey,
                text: 'パスキーで始める',
              }),
              el('button', {
                class: 'button button--text',
                type: 'button',
                disabled: signin.busy,
                onclick: signInWithPasskey,
                text: 'パスキーでログイン',
              }),
              el('button', {
                class: 'button button--text',
                type: 'button',
                disabled: signin.busy,
                onclick: startWithExistingKey,
                text: '既存のキーではじめる',
              }),
              !sheetNode && signin.notice ? el('p', { class: 'welcome__notice', role: 'status', text: signin.notice }) : null,
            ),
        sheetNode,
      ),
    ],
  };
}
