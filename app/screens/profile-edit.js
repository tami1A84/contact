// マイカードの編集のページ（#/me/edit）。下から出るシートではなく、ひとつの画面で開く。
// 開き方・保存・ウォレットの確かめは write-actions.js（シートのときと同じ）。ここは、見た目と入力だけ。
import { el } from '../dom.js';
import { glassCircle, nav } from '../components.js';
import { nwcStatus } from '../nwc-store.js';
import * as actions from '../write-actions.js';

function para(value) {
  return el('p', { class: 'sheet__text', text: value });
}

function notice(value) {
  return value ? el('p', { class: 'sheet__notice', role: 'status', text: value }) : null;
}

function actionsRow(...buttons) {
  return el('div', { class: 'sheet__actions' }, ...buttons);
}

function button({ label, onclick, primary = false, destructive = false, disabled = false }) {
  const classes = ['button', primary ? 'button--primary' : 'button--text', destructive ? 'button--destructive' : '']
    .filter(Boolean)
    .join(' ');
  return el('button', { class: classes, type: 'button', disabled, onclick, text: label });
}

// マイカードの編集（kind:0）。入れる項目は4つ。ほかの項目は、書き込みの中でそのまま残る
const PROFILE_ROWS = [
  { key: 'name', label: '名前' },
  { key: 'about', label: '自己紹介', multiline: true },
  { key: 'website', label: 'ウェブサイト', type: 'url', placeholder: 'https://' },
  { key: 'lud16', label: 'ライトニングアドレス', placeholder: 'name@example.com' },
];

function profileField({ key, label, type = 'text', placeholder = '', multiline = false, busy }) {
  const shared = {
    'aria-label': label,
    placeholder,
    autocomplete: 'off',
    autocorrect: 'off',
    disabled: busy,
    oninput: (event) => actions.setProfileField(key, event.currentTarget.value),
  };
  // 入力欄の中身は、value の属性ではなく、組み立てたあとに入れる（textarea は属性では入らないため）
  const input = multiline
    ? el('textarea', { class: 'keys-input keys-input--area', rows: '3', ...shared })
    : el('input', { class: 'keys-input', type, autocapitalize: 'off', ...shared });
  input.value = actions.profileText(key);
  return el('label', { class: 'sheet__field' }, el('span', { class: 'sheet__label', text: label }), input);
}

// マイカードの編集の中：ウォレット（Nostr Wallet Connect）。接続情報はこの端末にだけ保存する（kind:0 にもリレーにも出さない）。
// 表示は、つながっているかと、ウォレットのリレーのホスト名だけ（接続情報の文字列は出さない）
function nwcBlock({ status, notice: message }) {
  const input = el('input', {
    class: 'keys-input',
    type: 'password',
    'aria-label': 'ウォレットの接続情報',
    placeholder: 'nostr+walletconnect://…',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    oninput: (event) => actions.setNwcDraft(event.currentTarget.value),
  });
  input.value = actions.nwcText();
  return el(
    'section',
    { class: 'sheet__group', 'aria-label': 'ウォレット（Nostr Wallet Connect）' },
    el('p', { class: 'sheet__label', text: 'ウォレット（Nostr Wallet Connect）' }),
    para(status.connected ? `つながっています（リレー：${status.host}）。` : 'つながっていません。'),
    el('label', { class: 'sheet__field' }, el('span', { class: 'sheet__label', text: '接続情報' }), input),
    notice(message),
    status.connected ? actionsRow(button({ label: '接続を外す', destructive: true, onclick: actions.forgetNwc })) : null,
  );
}

// マイカードの編集のページ。並びは、上から、項目、ウォレット、保存・やめる
export function profileEditScreen(state) {
  const { pending, notice: message, nwcNotice } = state.write;
  const busy = Boolean(pending);
  return {
    bodyClass: 'screen screen--grouped',
    nodes: [
      nav({ start: glassCircle({ icon: 'back', label: 'マイカード', onClick: actions.leaveProfileEdit }), title: 'マイカードを編集' }),
      el(
        'main',
        { class: 'page-grouped column profile-edit' },
        para('変えた項目だけを送ります。確認済みアドレスと写真は、変わりません。'),
        ...PROFILE_ROWS.map((row) => profileField({ ...row, busy })),
        notice(message),
        // ウォレットは、下の保存で一緒に確かめて保存する（返事があったときだけ）
        nwcBlock({ status: nwcStatus(state.me.pubkey), notice: nwcNotice }),
        actionsRow(
          button({ label: busy ? '送信中…' : '保存', primary: true, disabled: busy, onclick: actions.submitProfile }),
          button({ label: 'やめる', disabled: busy, onclick: actions.leaveProfileEdit }),
        ),
      ),
    ],
  };
}
