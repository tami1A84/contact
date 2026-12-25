// リスト画面（連絡先の親の階層）。公開リストだけを出す。「自分だけ」（暗号化されたリスト）は表示しない（オーナーの指示）。
// 編集モード（pattern.lists）：各行の左に削除（確認のシートを経由する）、右に並べ替えのつまみ。行の名前を押すと、名前を変える。
import { el, icon } from '../dom.js';
import { glassCapsule, nav, syncNote } from '../components.js';
import { getState, setState, shownPeople } from '../store.js';
import { reorderPublicLists } from '../list-local.js';
import { openDeleteList, openNewList, openRename } from '../write-actions.js';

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

// 人数は、開いた一覧に出る数（ブロックした人は数えない）
const countText = (list) => (list.pubkeys ? String(list.pubkeys.filter((key) => !getState().blocked.has(key)).length) : '—');

// 通常の行：押すと、そのリストに絞った一覧へ進む
function listCell(list) {
  return el(
    'a',
    { class: 'cell', href: `#/lists/${encodeURIComponent(list.d)}` },
    el('span', { class: 'cell__title', text: list.title }),
    el('span', { class: 'cell__value', text: countText(list) }),
    icon('chevron', 'icon--chevron'),
  );
}

// 編集モードの行：左に削除（確認を経て消す）、中の名前を押すと名前を変える、右にならべ替えのつまみ
function editCell(list, index, count) {
  return el(
    'div',
    { class: 'cell cell--editing', 'data-list-row': list.d },
    el(
      'button',
      { class: 'edit-mark', type: 'button', 'aria-label': `${list.title}を削除`, onclick: () => openDeleteList(list.d) },
      icon('minus'),
    ),
    el(
      'button',
      { class: 'cell__main', type: 'button', onclick: () => openRename(list.d) },
      el('span', { class: 'cell__title', text: list.title }),
      el('span', { class: 'cell__value', text: countText(list) }),
    ),
    el(
      'button',
      {
        class: 'edit-handle',
        type: 'button',
        'aria-label': `${list.title}を並べ替え`,
        'data-handle': list.d,
        onpointerdown: (event) => startDrag(event, index),
        onkeydown: (event) => nudge(event, index, count),
      },
      icon('grip'),
    ),
  );
}

// つまみを押したまま上下に動かすと、行がついてきて、ほかの行が場所をあける。離した位置で順番を決める（端末に保存）
let drag = null;

function startDrag(event, index) {
  if (event.button > 0) return; // 主のボタン（タッチとペン）だけ
  const handle = event.currentTarget;
  const row = handle.closest('[data-list-row]');
  const rows = [...row.parentElement.querySelectorAll(':scope > [data-list-row]')];
  // 行の間隔（行の高さと余白）。測れないときは、1px として、位置の計算で割り算が壊れないようにする
  const step = (rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : row.offsetHeight) || 1;
  drag = { handle, rows, index, step, startY: event.clientY, pointerId: event.pointerId, target: index };
  handle.setPointerCapture(event.pointerId);
  row.classList.add('is-dragging');
  handle.addEventListener('pointermove', moveDrag);
  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', endDrag);
  event.preventDefault();
}

function moveDrag(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const { rows, index, step } = drag;
  const dy = event.clientY - drag.startY;
  const target = Math.min(rows.length - 1, Math.max(0, index + Math.round(dy / step)));
  drag.target = target;
  rows.forEach((node, i) => {
    let shift = 0;
    if (i === index) shift = dy;
    else if (index < target && i > index && i <= target) shift = -step;
    else if (target < index && i >= target && i < index) shift = step;
    node.style.transform = shift === 0 ? '' : `translateY(${shift}px)`;
  });
}

function endDrag(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const { handle, rows, index, target } = drag;
  drag = null;
  handle.removeEventListener('pointermove', moveDrag);
  handle.removeEventListener('pointerup', endDrag);
  handle.removeEventListener('pointercancel', endDrag);
  for (const node of rows) {
    node.style.transform = '';
    node.classList.remove('is-dragging');
  }
  if (event.type === 'pointerup' && target !== index) reorderPublicLists(index, target);
}

// 矢印キーで1つずつ動かす（キーボードや支援技術を使う人のため）。動かした後も、同じつまみにフォーカスを残す
function nudge(event, index, count) {
  const direction = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
  if (direction === 0) return;
  event.preventDefault();
  const to = index + direction;
  if (to < 0 || to >= count) return;
  const d = event.currentTarget.dataset.handle;
  reorderPublicLists(index, to);
  document.querySelector(`[data-handle="${CSS.escape(d)}"]`)?.focus();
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
        ? lists.map((list, index) => (editing ? editCell(list, index, lists.length) : listCell(list)))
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
        { class: 'page-grouped page-lists column' },
        el(
          'a',
          { class: 'cell', href: '#/contacts' },
          icon('users'),
          el('span', { class: 'cell__title', text: 'すべての連絡先' }),
          el('span', { class: 'cell__value', text: String(shownPeople(state, state.contacts).length) }),
          icon('chevron', 'icon--chevron'),
        ),
        syncNote(state.sync),
        editing ? el('p', { class: 'sync-note', text: '行を押すと名前を変えられます。右のつまみで並べ替えられます。' }) : null,
        ...GROUPS.map((group) => groupNode(group, state.lists.filter((l) => !l.isPrivate), editing)),
      ),
    ],
  };
}
