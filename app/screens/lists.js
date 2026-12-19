// リスト画面（連絡先の親の階層）。公開リストだけを出す。「自分だけ」（暗号化されたリスト）は表示しない（オーナーの指示）。
import { el, icon } from '../dom.js';
import { glassCapsule, nav, syncNote } from '../components.js';
import { setState } from '../store.js';
import { openNewList, openRename } from '../write-actions.js';

const GROUPS = [{ key: 'public', title: '公開リスト' }];
const OPEN_KEY_PREFIX = 'contacts.group-open.';

function readOpen(key) {
  try {
    return localStorage.getItem(OPEN_KEY_PREFIX + key) !== 'closed';
  } catch {
    return true;
  }
}

function writeOpen(key, open) {
  try {
    localStorage.setItem(OPEN_KEY_PREFIX + key, open ? 'open' : 'closed');
  } catch {
    // 保存できなくても、表示はそのまま変える
  }
}

// 行の中身。編集のときは、行を押すと名前を変えるシートが開く（削除・並べ替えは、まだ作らない）
function listCell(list, editing) {
  const parts = [
    el('span', { class: 'cell__title', text: list.title }),
    el('span', { class: 'cell__value', text: list.pubkeys ? String(list.pubkeys.length) : '—' }),
    icon('chevron', 'icon--chevron'),
  ];
  if (editing) return el('button', { class: 'cell', type: 'button', onclick: () => openRename(list.d) }, ...parts);
  return el('a', { class: 'cell', href: `#/lists/${encodeURIComponent(list.d)}` }, ...parts);
}

function groupNode({ key, title }, lists, editing) {
  return el(
    'details',
    {
      class: 'group',
      open: readOpen(key),
      ontoggle: (event) => writeOpen(key, event.currentTarget.open),
    },
    el('summary', {}, el('span', { text: title }), icon('down', 'icon--small')),
    el(
      'div',
      { class: 'group__body' },
      lists.length > 0
        ? lists.map((list) => listCell(list, editing))
        : el('p', { class: 'cell cell--empty', text: 'まだリストはありません' }),
    ),
  );
}

export function listsScreen(state) {
  const editing = state.listsEditing;
  return {
    bodyClass: 'screen screen--grouped',
    nodes: [
      nav({
        start: glassCapsule({ text: editing ? '完了' : '編集', onClick: () => setState({ listsEditing: !editing }) }),
        title: 'リスト',
        end: glassCapsule({ text: 'リストを追加', onClick: () => openNewList() }),
      }),
      el(
        'main',
        { class: 'page-grouped column' },
        el(
          'a',
          { class: 'cell', href: '#/contacts' },
          icon('users'),
          el('span', { class: 'cell__title', text: 'すべての連絡先' }),
          el('span', { class: 'cell__value', text: String(state.contacts.length) }),
          icon('chevron', 'icon--chevron'),
        ),
        syncNote(state.sync),
        editing ? el('p', { class: 'sync-note', text: '行を押すと、名前を変えられます。' }) : null,
        ...GROUPS.map((group) => groupNode(group, state.lists.filter((l) => !l.isPrivate), editing)),
      ),
    ],
  };
}
