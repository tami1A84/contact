// 連絡先とリストの書き込みのシート（flow.contacts-write）。開き方と送り方は write-actions.js にある。
// 中身は state.write から出す（組み直しのたびに作り直すので、状態に合わせる）。
import { el, icon } from '../dom.js';
import { sheet } from '../components.js';
import { displayName, npubOf, shortNpub } from '../format.js';
import { qrBox } from '../qr.js';
import { scanVideo } from '../qr-scan.js';
import { knownPeople } from '../store.js';
import { SATS_PRESETS } from '../zap.js';
import { nwcStatus } from '../nwc-store.js';
import * as actions from '../write-actions.js';

const TITLE_ID = 'write-title';

function sheetOf(...children) {
  return sheet({ labelledBy: TITLE_ID, oncancel: actions.closeWrite }, ...children);
}

function title(value) {
  return el('h2', { id: TITLE_ID, class: 'sheet__title', text: value });
}

function para(value) {
  return el('p', { class: 'sheet__text', text: value });
}

function notice(value) {
  return value ? el('p', { class: 'sheet__notice', role: 'status', text: value }) : null;
}

// 人数が大きく減るときの確認（数字を出す）。送るのは「減らして送る」を押したときだけ
function shrinkBlock(shrink) {
  return shrink ? para(`${shrink.label}が${shrink.before}人から${shrink.after}人になります。`) : null;
}

function actionsRow(...buttons) {
  return el('div', { class: 'sheet__actions' }, ...buttons);
}

function button({ label, onclick, primary = false, destructive = false, disabled = false, pressed }) {
  const classes = ['button', primary ? 'button--primary' : 'button--text', destructive ? 'button--destructive' : '']
    .filter(Boolean)
    .join(' ');
  return el('button', {
    class: classes,
    type: 'button',
    disabled,
    onclick,
    'aria-pressed': pressed === undefined ? undefined : String(pressed),
    text: label,
  });
}

// カメラで読めないときの理由（読み取りの状態ごとに、次にできることを書く）
const SCAN_NOTICE = Object.freeze({
  denied: 'カメラを使えませんでした。カメラの使用を許可してから、もう一度お試しください。',
  unavailable: 'この端末では、カメラでQRコードを読み取れません。Nostr ID を入力してください。',
  failed: 'カメラを開けませんでした。少し待ってから、もう一度お試しください。',
});

// Nostr ID を入れる欄。右端にカメラのボタン（読み取り中と送信中は押せない）
function idField({ busy, scanning }) {
  const input = el('input', {
    class: 'keys-input',
    type: 'text',
    'aria-label': 'Nostr ID または公開鍵',
    placeholder: 'npub1… または公開鍵',
    value: actions.draftText(),
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    disabled: busy,
    oninput: (event) => actions.setDraft(event.currentTarget.value),
  });
  const camera = el(
    'button',
    {
      class: 'sheet__input-action',
      type: 'button',
      'aria-label': 'カメラでQRコードを読み取る',
      disabled: busy || scanning,
      onclick: actions.openScan,
    },
    icon('camera'),
  );
  return el('div', { class: 'sheet__input' }, input, camera);
}

// 読み取りの面。準備中は文字だけ。読み取り中は映像（組み直しても、同じ映像を入れ直す）
function scanPanel(scan) {
  const video = scan === 'scanning' ? scanVideo() : null;
  return el(
    'div',
    { class: 'sheet__scan' },
    video
      ? el('div', { class: 'scan' }, video)
      : el('div', { class: 'scan scan--wait', role: 'status', text: 'カメラを準備しています…' }),
    video ? para('QRコードを枠に合わせてください。') : null,
    button({ label: '読み取りをやめる', onclick: actions.cancelScan }),
  );
}

// 連絡先に追加。カードから開いたときは相手の名前を出す。dock から開いたときは、Nostr ID を入れる欄（カメラで読むボタンつき）を出す
function addSheet({ profile, name, pending, notice: message, scan, fromLink }) {
  const busy = Boolean(pending);
  const scanning = scan === 'starting' || scan === 'scanning';
  return sheetOf(
    title('連絡先に追加'),
    profile
      ? para(`${name} を連絡先に追加します。`)
      : para(
          fromLink
            ? 'リンクから開いた人を連絡先に追加します。「追加」を押すまで、何も書きません。'
            : 'Nostr ID（npub1…）か、公開鍵（64文字の16進数）を入れてください。',
        ),
    profile ? null : idField({ busy, scanning }),
    scanning ? scanPanel(scan) : null,
    notice(SCAN_NOTICE[scan]),
    // 最初に追加するときだけ、1度伝える（flow.contacts-write）
    actions.publicNoticeNeeded() ? para('連絡先は公開されます。') : null,
    notice(message),
    actionsRow(
      button({ label: busy ? '送信中…' : '追加', primary: true, disabled: busy, onclick: actions.submitAdd }),
      button({ label: 'やめる', disabled: busy, onclick: actions.closeWrite }),
    ),
  );
}

// マイカードの「QRコード」。自分の Nostr ID を、読み取れる形で出す（読むだけで、書き込みはない）
function myQrSheet({ pubkey }) {
  const npub = npubOf(pubkey);
  return sheetOf(
    title('QRコード'),
    para('相手がこのQRコードを読み取ると、あなたを連絡先に追加できます。'),
    qrBox(npub, 'Nostr ID のQRコード'),
    el('p', { class: 'sheet__id', text: shortNpub(npub) }),
    actionsRow(button({ label: '閉じる', onclick: actions.closeWrite })),
  );
}

// 「…」メニュー（他人のカード）：リストに追加、連絡先から削除（入っていなければ連絡先に追加）
function menuSheet({ pubkey, name, isContact }) {
  return sheetOf(
    title(name),
    actionsRow(
      button({ label: 'リストに追加', onclick: () => actions.openLists(pubkey) }),
      isContact
        ? button({ label: '連絡先から削除', destructive: true, onclick: () => actions.openRemove(pubkey) })
        : button({ label: '連絡先に追加', onclick: () => actions.openAdd(pubkey) }),
      button({ label: 'やめる', onclick: actions.closeWrite }),
    ),
  );
}

// リストに入れる・外す。公開リストだけを出す（「自分だけ」は表示しない）。切り替えのたびに書く
function listRow(list, pubkey, pending) {
  const on = (list.pubkeys ?? []).includes(pubkey);
  const sending = pending?.kind === 'list' && pending.d === list.d;
  return el(
    'button',
    {
      class: 'sheet__row',
      type: 'button',
      'aria-pressed': String(on),
      disabled: Boolean(pending),
      onclick: () => actions.toggleListMembership(list.d, pubkey),
    },
    el('span', { class: 'sheet__name', text: list.title }),
    el('span', { class: 'sheet__state', text: sending ? '送信中' : on ? '入っています' : '' }),
  );
}

function listsSheet({ state, pubkey, name, pending, notice: message, shrink }) {
  const lists = state.lists.filter((list) => !list.isPrivate);
  return sheetOf(
    title('リストに追加'),
    para(`${name} を入れるリストを選んでください。`),
    lists.length === 0
      ? para('リストはまだありません。リスト画面の「リストを追加」から作れます。')
      : el('div', { class: 'sheet__list' }, ...lists.map((list) => listRow(list, pubkey, pending))),
    shrinkBlock(shrink),
    notice(message),
    shrink
      ? actionsRow(
          button({ label: '減らして送る', primary: true, destructive: true, onclick: actions.confirmShrink }),
          button({ label: 'やめる', onclick: actions.cancelShrink }),
        )
      : actionsRow(button({ label: '閉じる', onclick: actions.closeWrite })),
  );
}

function removeSheet({ name, pending, notice: message, shrink }) {
  const busy = Boolean(pending);
  return sheetOf(
    title('連絡先から削除しますか'),
    para(`${name} を連絡先から外します。`),
    shrinkBlock(shrink),
    notice(message),
    shrink
      ? actionsRow(
          button({ label: '減らして削除', destructive: true, disabled: busy, onclick: actions.confirmShrink }),
          button({ label: 'やめる', disabled: busy, onclick: actions.cancelShrink }),
        )
      : actionsRow(
          button({ label: busy ? '送信中…' : '連絡先から削除', destructive: true, disabled: busy, onclick: actions.removePerson }),
          button({ label: 'やめる', disabled: busy, onclick: actions.closeWrite }),
        ),
  );
}

// リストを追加：名前だけ。「自分だけ」のスイッチは置かない（オーナーの指示：今は作らない）
function newListSheet({ pending, notice: message }) {
  const busy = Boolean(pending);
  return sheetOf(
    title('リストを追加'),
    el('input', {
      class: 'keys-input',
      type: 'text',
      'aria-label': 'リスト名',
      placeholder: 'リスト名',
      value: actions.draftText(),
      autocomplete: 'off',
      autocorrect: 'off',
      disabled: busy,
      oninput: (event) => actions.setDraft(event.currentTarget.value),
    }),
    notice(message),
    actionsRow(
      button({ label: busy ? '送信中…' : '作る', primary: true, disabled: busy, onclick: actions.submitNewList }),
      button({ label: 'やめる', disabled: busy, onclick: actions.closeWrite }),
    ),
  );
}

// リストの名前を変える。名前だけを送る（中の人は、書き込みの中で残す）。開いたときは、今の名前を入れてある
function renameSheet({ list, pending, notice: message }) {
  if (!list) {
    return sheetOf(title('リストが見つかりません'), actionsRow(button({ label: '閉じる', onclick: actions.closeWrite })));
  }
  const busy = Boolean(pending);
  return sheetOf(
    title('リストの名前を変える'),
    el('input', {
      class: 'keys-input',
      type: 'text',
      'aria-label': 'リスト名',
      placeholder: 'リスト名',
      value: actions.draftText(),
      autocomplete: 'off',
      autocorrect: 'off',
      disabled: busy,
      oninput: (event) => actions.setDraft(event.currentTarget.value),
    }),
    notice(message),
    actionsRow(
      button({ label: busy ? '送信中…' : '変える', primary: true, disabled: busy, onclick: actions.submitRename }),
      button({ label: 'やめる', disabled: busy, onclick: actions.closeWrite }),
    ),
  );
}

// リストを消す。確認のシート（pattern.lists：削除は確認を経由する）。送って受け付けられたら、一覧から外れる
function deleteListSheet({ list, pending, notice: message }) {
  if (!list) {
    return sheetOf(title('リストが見つかりません'), actionsRow(button({ label: '閉じる', onclick: actions.closeWrite })));
  }
  const busy = Boolean(pending);
  // 人数を出して確認する（flow.contacts-write）。中の人は、連絡先からは外れない
  const members = list.pubkeys?.length ?? 0;
  return sheetOf(
    title('リストを削除しますか'),
    para(
      members > 0
        ? `「${list.title}」（${members}人）を削除します。中の人は、連絡先に残ります。`
        : `「${list.title}」を削除します。`,
    ),
    para('ほかのアプリでは、消えるまで時間がかかることがあります。'),
    notice(message),
    actionsRow(
      button({ label: busy ? '送信中…' : 'リストを削除', destructive: true, disabled: busy, onclick: actions.submitDeleteList }),
      button({ label: 'やめる', disabled: busy, onclick: actions.closeWrite }),
    ),
  );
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

function profileSheet({ state, pending, notice: message, nwcNotice }) {
  const busy = Boolean(pending);
  return sheetOf(
    title('マイカードを編集'),
    para('変えた項目だけを送ります。確認済みアドレスと写真は、変わりません。'),
    ...PROFILE_ROWS.map((row) => profileField({ ...row, busy })),
    notice(message),
    // ウォレットは、保存とは別に、押したときに保存される。保存・やめるの並びは、シートの最後のまま
    nwcBlock({ status: nwcStatus(state.me.pubkey), notice: nwcNotice }),
    actionsRow(
      button({ label: busy ? '送信中…' : '保存', primary: true, disabled: busy, onclick: actions.submitProfile }),
      button({ label: 'やめる', disabled: busy, onclick: actions.closeWrite }),
    ),
  );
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
    para('接続情報は、この端末にだけ保存します。リレーにも、マイカードにも出しません。'),
    el('label', { class: 'sheet__field' }, el('span', { class: 'sheet__label', text: '接続情報' }), input),
    notice(message),
    actionsRow(
      button({ label: '接続する', primary: true, onclick: actions.saveNwc }),
      status.connected ? button({ label: '接続を外す', destructive: true, onclick: actions.forgetNwc }) : null,
    ),
  );
}

// 送っている間は、Escape で閉じない（払いの結果を、このシートで見届けられるように）。それ以外は、ふつうに閉じる
function zapSheetOf(busy, ...children) {
  return sheet(
    {
      labelledBy: TITLE_ID,
      oncancel: (event) => {
        if (busy) event.preventDefault();
        else actions.closeWrite();
      },
    },
    ...children,
  );
}

// 連絡先カードの Zap。金額を選び、ひとことを入れて、送る。送るたびに Face ID で確認する（flow.passkey-signin）。
// ウォレットが無いときは、請求書をコピーして、外のウォレットで払う。
function zapSheet({ name, notice: message, zap }) {
  const sats = zap?.sats ?? SATS_PRESETS[1];
  const busy = Boolean(zap?.sending);
  if (zap?.paid) {
    return zapSheetOf(busy,
      title(`${name} に送りました`),
      para(`${sats} sats を送りました。`),
      notice(message),
      actionsRow(button({ label: '閉じる', primary: true, onclick: actions.closeWrite })),
    );
  }
  if (zap?.invoice) {
    return zapSheetOf(busy,
      title(`${name} への請求書`),
      para(`${sats} sats の請求書です。外のウォレットで払ってください。払っても、この画面は変わりません。`),
      invoiceField(zap.invoice),
      notice(message),
      actionsRow(
        button({ label: 'コピー', primary: true, onclick: actions.copyInvoice }),
        button({ label: '閉じる', onclick: actions.closeWrite }),
      ),
    );
  }
  return zapSheetOf(busy,
    title(`${name} に Zap`),
    para('金額を選んで、送るを押してください。送るたびに Face ID で確認します。'),
    el(
      'div',
      { class: 'sheet__actions', role: 'group', 'aria-label': '金額' },
      ...SATS_PRESETS.map((value) =>
        button({
          label: `${value} sats`,
          primary: value === sats,
          pressed: value === sats,
          disabled: busy,
          onclick: () => actions.setZapSats(value),
        }),
      ),
    ),
    commentField({ busy }),
    notice(message),
    actionsRow(
      button({ label: busy ? '送信中…' : '送る', primary: true, disabled: busy, onclick: actions.submitZap }),
      button({ label: 'やめる', disabled: busy, onclick: actions.closeWrite }),
    ),
  );
}

function commentField({ busy }) {
  const input = el('input', {
    class: 'keys-input',
    type: 'text',
    'aria-label': 'ひとこと（任意）',
    placeholder: '任意。200文字まで',
    autocomplete: 'off',
    autocorrect: 'off',
    disabled: busy,
    oninput: (event) => actions.setZapComment(event.currentTarget.value),
  });
  input.value = actions.zapCommentText();
  return el('label', { class: 'sheet__field' }, el('span', { class: 'sheet__label', text: 'ひとこと（任意）' }), input);
}

// 請求書は長い文字列なので、読み取り専用の欄に入れる（コピーできるように）
function invoiceField(invoice) {
  const area = el('textarea', {
    class: 'keys-input keys-input--area',
    rows: '4',
    readonly: true,
    spellcheck: 'false',
    autocapitalize: 'off',
    'aria-label': '請求書',
  });
  area.value = invoice;
  return el('label', { class: 'sheet__field' }, el('span', { class: 'sheet__label', text: '請求書' }), area);
}

// 開いているシートの配列（0か1つ）。main.js が、画面の後ろに足す
export function writeSheets(state) {
  const { sheet: open, pubkey, listId, pending, notice: message, shrink, scan, fromLink, zap, nwcNotice } = state.write;
  if (!open || !state.me) return [];
  const profile = pubkey ? (knownPeople(state).get(pubkey) ?? { pubkey }) : null;
  const ctx = {
    state,
    pubkey,
    profile,
    name: profile ? displayName(profile) : '',
    isContact: Boolean(pubkey) && state.contacts.some((person) => person.pubkey === pubkey),
    pending,
    notice: message,
    shrink,
    scan,
    fromLink,
    zap,
    nwcNotice,
  };
  switch (open) {
    case 'add':
      return [addSheet(ctx)];
    case 'myQr':
      return [myQrSheet({ pubkey: state.me.pubkey })];
    case 'menu':
      return [menuSheet(ctx)];
    case 'lists':
      return [listsSheet(ctx)];
    case 'remove':
      return [removeSheet(ctx)];
    case 'newList':
      return [newListSheet(ctx)];
    case 'rename':
      return [renameSheet({ ...ctx, list: state.lists.find((l) => l.d === listId && !l.isPrivate) ?? null })];
    case 'deleteList':
      return [deleteListSheet({ ...ctx, list: state.lists.find((l) => l.d === listId && !l.isPrivate) ?? null })];
    case 'profile':
      return [profileSheet(ctx)];
    case 'zap':
      return [zapSheet(ctx)];
    default:
      return [];
  }
}
