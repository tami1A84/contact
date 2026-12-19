// 連絡先とリストの書き込みのシート（flow.contacts-write）。開き方と送り方は write-actions.js にある。
// 中身は state.write から出す（組み直しのたびに作り直すので、状態に合わせる）。
import { el } from '../dom.js';
import { sheet } from '../components.js';
import { displayName } from '../format.js';
import { knownPeople } from '../store.js';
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

function button({ label, onclick, primary = false, destructive = false, disabled = false }) {
  const classes = ['button', primary ? 'button--primary' : 'button--text', destructive ? 'button--destructive' : '']
    .filter(Boolean)
    .join(' ');
  return el('button', { class: classes, type: 'button', disabled, onclick, text: label });
}

// 連絡先に追加。カードから開いたときは相手の名前を出す。dock から開いたときは、Nostr ID を入れる欄を出す
function addSheet({ profile, name, pending, notice: message }) {
  const busy = Boolean(pending);
  const field = profile
    ? null
    : el('input', {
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
  return sheetOf(
    title('連絡先に追加'),
    profile
      ? para(`${name} を連絡先に追加します。`)
      : para('Nostr ID（npub1…）か、公開鍵（64文字の16進数）を入れてください。'),
    field,
    // 最初に追加するときだけ、1度伝える（flow.contacts-write）
    actions.publicNoticeNeeded() ? para('連絡先は公開されます。') : null,
    notice(message),
    actionsRow(
      button({ label: busy ? '送信中…' : '追加', primary: true, disabled: busy, onclick: actions.submitAdd }),
      button({ label: 'やめる', disabled: busy, onclick: actions.closeWrite }),
    ),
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

// 開いているシートの配列（0か1つ）。main.js が、画面の後ろに足す
export function writeSheets(state) {
  const { sheet: open, pubkey, listId, pending, notice: message, shrink } = state.write;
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
  };
  switch (open) {
    case 'add':
      return [addSheet(ctx)];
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
    default:
      return [];
  }
}
