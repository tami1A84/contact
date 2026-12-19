// リスト画面（連絡先の親の階層）。公開リストと「自分だけ」を分けて出す（pattern.lists）
import { el, icon } from '../dom.js';
import { glassCapsule, nav, syncNote } from '../components.js';

const GROUPS = [
  { key: 'public', title: '公開リスト', isPrivate: false },
  { key: 'private', title: '自分だけ', isPrivate: true },
];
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

function listCell(list) {
  return el(
    'a',
    { class: 'cell', href: `#/lists/${encodeURIComponent(list.d)}` },
    el('span', { class: 'cell__title', text: list.title }),
    el('span', { class: 'cell__value', text: list.pubkeys ? String(list.pubkeys.length) : '—' }),
    icon('chevron', 'icon--chevron'),
  );
}

function groupNode({ key, title }, lists) {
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
      lists.length > 0 ? lists.map(listCell) : el('p', { class: 'cell cell--empty', text: 'まだリストはありません' }),
    ),
  );
}

export function listsScreen(state) {
  return {
    bodyClass: 'screen screen--grouped',
    nodes: [
      nav({
        start: glassCapsule({ text: '編集' }),
        title: 'リスト',
        end: glassCapsule({ text: 'リストを追加' }),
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
        ...GROUPS.map((group) => groupNode(group, state.lists.filter((l) => l.isPrivate === group.isPrivate))),
      ),
    ],
  };
}
