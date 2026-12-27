// 初回の画面：アプリアイコン、アプリ名、主ボタン「パスキーで始める」、テキストボタン「既存のキーではじめる」（flow.passkey-signin）。
// 形・ボタンの順・言葉は、@twig の4つのアプリで共通（flow.passkey-signin の「4つのアプリで共通」）。
// 「既存のキーではじめる」のシート：「パスキーでサインイン」「バックアップのファイルで入る」「秘密鍵を取り込む」。
// 「秘密鍵を取り込む」は、鍵とセキュリティと同じ取り込みのシートを開く（オーナーの依頼、2026-12-19）
import { el, icon } from '../dom.js';
import { avatar, sheet } from '../components.js';
import { cleanLine, displayName } from '../format.js';
import { backupSheet, importSheet } from './keys.js';
import {
  TEXT,
  addressText,
  askAddress,
  askToOpen,
  chooseAccount,
  countTap,
  dismiss,
  enterWithBackup,
  importFromWelcome,
  openUnknown,
  restoreFromBackup,
  setAddress,
  signInWithPasskey,
  startWithExistingKey,
  startWithNewPasskey,
  useExtension,
  useSignerApp,
} from '../signin.js';

const UNAVAILABLE = { unsupported: TEXT.unsupported, insecure: TEXT.insecure };
// シートの見出しは、どの段でも「既存のキーではじめる」（4つのアプリで同じ）
const SHEET_TITLE = '既存のキーではじめる';
// 隠した入り口のシート（flow.passkey-signin の「隠した入り口」）
const OTHER_TITLE = 'ほかの方法ではじめる';

const sheetNotice = (notice) => (notice ? el('p', { class: 'sheet__notice', role: 'status', text: notice }) : null);

// 隠したファイル入力。ボタンから開く
function filePicker(onFile) {
  return el('input', {
    type: 'file',
    accept: 'application/json,.json',
    hidden: true,
    onchange: (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) onFile(file);
    },
  });
}

// 「既存のキーではじめる」：パスキーでサインイン、バックアップのファイルで入る、秘密鍵を取り込む
function existingSheet(busy, notice) {
  const fileInput = filePicker(enterWithBackup);
  return sheet(
    { labelledBy: 'sheet-title', oncancel: dismiss },
    el('h2', { id: 'sheet-title', class: 'sheet__title', text: SHEET_TITLE }),
    sheetNotice(notice),
    el(
      'div',
      { class: 'sheet__actions' },
      el('button', { class: 'button button--primary', type: 'button', disabled: busy, onclick: signInWithPasskey, text: 'パスキーでサインイン' }),
      el('button', { class: 'button button--text', type: 'button', disabled: busy, onclick: () => fileInput.click(), text: 'バックアップのファイルで入る' }),
      fileInput,
      el('button', { class: 'button button--text', type: 'button', disabled: busy, onclick: importFromWelcome, text: '秘密鍵を取り込む' }),
      el('button', { class: 'button button--text', type: 'button', onclick: dismiss, text: 'やめる' }),
    ),
  );
}

function ambiguousSheet(choice, busy) {
  return sheet(
    { labelledBy: 'sheet-title', oncancel: dismiss },
    el('h2', { id: 'sheet-title', class: 'sheet__title', text: SHEET_TITLE }),
    el('p', { class: 'sheet__text', text: 'アカウントを選ぶ' }),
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
  if (choice.step === 'confirm') {
    return sheet(
      { labelledBy: 'sheet-title', oncancel: dismiss },
      el('h2', { id: 'sheet-title', class: 'sheet__title', text: SHEET_TITLE }),
      el('p', { class: 'sheet__text', text: TEXT.deriveNote }),
      sheetNotice(notice),
      el(
        'div',
        { class: 'sheet__actions' },
        el('button', { class: 'button button--primary', type: 'button', disabled: busy, onclick: openUnknown, text: '始める' }),
        el('button', { class: 'button button--text', type: 'button', onclick: dismiss, text: 'やめる' }),
      ),
    );
  }
  // 「バックアップのファイルを選ぶ」は、隠したファイル入力を開く（このパスキーのバックアップだけ）
  const fileInput = filePicker(restoreFromBackup);
  return sheet(
    { labelledBy: 'sheet-title', oncancel: dismiss },
    el('h2', { id: 'sheet-title', class: 'sheet__title', text: SHEET_TITLE }),
    el('p', { class: 'sheet__text', text: TEXT.noKeyInfo }),
    sheetNotice(notice),
    el(
      'div',
      { class: 'sheet__actions' },
      el('button', { class: 'button button--primary', type: 'button', disabled: busy, onclick: () => fileInput.click(), text: 'バックアップのファイルを選ぶ' }),
      fileInput,
      el('button', { class: 'button button--text', type: 'button', disabled: busy, onclick: askToOpen, text: 'このパスキーの鍵で始める' }),
      el('button', { class: 'button button--text', type: 'button', onclick: dismiss, text: 'やめる' }),
    ),
  );
}

// 隠した入り口：「Nostr Login」（署名アプリの接続先を入れる）と「拡張機能（NIP-07）」
function otherSheet({ step, waiting }, notice) {
  const title = el('h2', { id: 'sheet-title', class: 'sheet__title', text: OTHER_TITLE });
  const cancel = el('button', { class: 'button button--text', type: 'button', onclick: dismiss, text: 'やめる' });
  if (step !== 'address') {
    return sheet(
      { labelledBy: 'sheet-title', oncancel: dismiss },
      title,
      sheetNotice(notice),
      el(
        'div',
        { class: 'sheet__actions' },
        el('button', { class: 'button button--primary', type: 'button', onclick: askAddress, text: 'Nostr Login' }),
        el('button', { class: 'button button--text', type: 'button', disabled: waiting, onclick: useExtension, text: '拡張機能（NIP-07）' }),
        cancel,
      ),
    );
  }
  return sheet(
    { labelledBy: 'sheet-title', oncancel: dismiss },
    title,
    el('input', {
      class: 'keys-input',
      type: 'text',
      inputmode: 'url',
      value: addressText(),
      'aria-label': '接続先',
      placeholder: 'bunker://…',
      autocomplete: 'off',
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'go',
      disabled: waiting,
      oninput: (event) => setAddress(event.target.value),
      onkeydown: (event) => {
        if (event.key === 'Enter' && !event.isComposing) useSignerApp();
      },
    }),
    sheetNotice(notice),
    el(
      'div',
      { class: 'sheet__actions' },
      el('button', { class: 'button button--primary', type: 'button', disabled: waiting, onclick: useSignerApp, text: 'サインイン' }),
      cancel,
    ),
  );
}

// 既存のキーではじめるときの取り込みのシート。バックアップを保存するまで「完了」は押せない（鍵とセキュリティと同じ）
function keySheet(keys) {
  if (keys.sheet === 'import') return importSheet(keys);
  if (keys.sheet === 'backup' && keys.pending) return backupSheet(keys);
  return null;
}

function choiceSheet(choice, busy, notice) {
  if (choice.kind === 'existing') return existingSheet(busy, notice);
  if (choice.kind === 'ambiguous') return ambiguousSheet(choice, busy);
  if (choice.kind === 'other') return otherSheet(choice, notice);
  return unknownSheet(choice, busy, notice);
}

export function welcomeScreen(state) {
  const { signin, keys } = state;
  const unavailable = UNAVAILABLE[signin.support];
  const sheetNode = signin.choice ? choiceSheet(signin.choice, signin.busy, signin.notice) : keySheet(keys);
  // お知らせ（使えない端末、http）とエラーは、ボタンの上に1行。使えないときは主ボタンを押せなくする
  const notice = unavailable || (!sheetNode && signin.notice) || '';
  return {
    bodyClass: 'screen screen--plain',
    nodes: [
      el(
        'main',
        { class: 'welcome', onclick: countTap },
        el(
          'div',
          { class: 'welcome__hero' },
          el('img', { class: 'welcome__icon', src: 'icons/art-192.png', alt: '', width: '112', height: '112' }),
          el('h1', { class: 'welcome__title', text: '連絡先' }),
        ),
        el(
          'div',
          { class: 'welcome__actions' },
          notice ? el('p', { class: 'welcome__notice', role: 'status', text: notice }) : null,
          el('button', {
            class: 'button button--primary',
            type: 'button',
            disabled: signin.busy || Boolean(unavailable),
            onclick: startWithNewPasskey,
            text: 'パスキーで始める',
          }),
          el('button', {
            class: 'button button--text',
            type: 'button',
            disabled: signin.busy,
            onclick: startWithExistingKey,
            text: '既存のキーではじめる',
          }),
        ),
        sheetNode,
      ),
    ],
  };
}
