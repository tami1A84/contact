// 連絡先の一覧（pattern.contact-list）。検索は手元の連絡先だけを絞り込む。
import { el, icon } from '../dom.js';
import { avatar, glassCircle, homeScreenNotice, nav, syncNote } from '../components.js';
import { compareNames, cleanLine, displayName, npubOf, SECTION_ORDER, sectionKeyOf } from '../format.js';
import { knownPeople, mayLoadPicture, shownPeople } from '../store.js';
import { openAdd } from '../write-actions.js';
import { canDictate, dictate } from '../dictate.js';

const SECTION_THRESHOLD = 20;

function cardHref(profile) {
  return `#/p/${npubOf(profile.pubkey)}`;
}

function myRow(me) {
  return el(
    'a',
    { class: 'row row--mycard', href: '#/me' },
    avatar(me, { transition: true }),
    el(
      'span',
      { class: 'row__text' },
      el('span', { class: 'row__title', text: displayName(me) }),
      el('span', { class: 'row__subtitle', text: 'マイカード' }),
    ),
  );
}

function personRow(profile, state) {
  // マイカードの行と同じ名前のアバターを二重に付けないよう、「自分」の行では遷移名を付けない
  const isMe = Boolean(state.me) && profile.pubkey === state.me.pubkey;
  return el(
    'a',
    { class: 'row', href: cardHref(profile) },
    avatar(profile, { transition: !isMe, photo: mayLoadPicture(state, profile.pubkey) }),
    el('span', { class: 'row__title', text: displayName(profile) }),
    isMe ? el('span', { class: 'row__trailing', text: '自分' }) : null,
  );
}

function matches(profile, query) {
  const name = displayName(profile).toLowerCase();
  const address = cleanLine(profile.nip05, 254).toLowerCase();
  const npub = npubOf(profile.pubkey).toLowerCase();
  return name.includes(query) || address.includes(query) || npub.includes(query);
}

function sections(state, sorted) {
  const groups = new Map();
  for (const profile of sorted) {
    const key = sectionKeyOf(displayName(profile));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(profile);
  }
  const keys = SECTION_ORDER.filter((key) => groups.has(key));
  return [
    ...keys.map((key, i) =>
      el(
        'section',
        { class: 'list__section', id: `sec-${i}`, 'data-section': key, 'aria-labelledby': `sec-${i}-h` },
        el('h2', { class: 'list__header', id: `sec-${i}-h`, text: key }),
        ...groups.get(key).map((p) => personRow(p, state)),
      ),
    ),
    sectionIndex(keys),
  ];
}

// 右端の索引（A–Z、あ–わ、#）。文字は小さく、押せる幅は --hit-min。指でなぞっても飛べる
function sectionIndex(keys) {
  const jump = (i) => {
    const target = document.getElementById(`sec-${i}`);
    if (target) target.scrollIntoView({ block: 'start' });
  };
  const nav = el(
    'nav',
    { class: 'index', 'aria-label': '索引' },
    ...keys.map((key, i) =>
      el('button', { class: 'index__key', type: 'button', 'data-i': String(i), 'aria-label': `${key}へ移動`, onclick: () => jump(i) }, key),
    ),
  );
  const keyAt = (event) => {
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.index__key');
    return hit && nav.contains(hit) ? hit.dataset.i : null;
  };
  let last = null;
  nav.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') return; // マウスはクリックで十分
    nav.setPointerCapture(event.pointerId);
    last = keyAt(event);
    if (last !== null) jump(Number(last));
  });
  nav.addEventListener('pointermove', (event) => {
    if (!nav.hasPointerCapture(event.pointerId)) return;
    const i = keyAt(event);
    if (i !== null && i !== last) {
      last = i;
      jump(Number(i));
    }
  });
  return nav;
}

function emptyNote(text) {
  return el('section', { class: 'empty' }, el('p', { class: 'empty__text', text }));
}

function emptyAdd() {
  return el(
    'section',
    { class: 'empty' },
    el('p', { class: 'empty__text', text: 'Nostrでつながっている人をここに集めましょう' }),
    el('button', { class: 'button button--primary', type: 'button', onclick: () => openAdd() }, '連絡先に追加'),
  );
}

// 一覧の最下部の案内。すべての連絡先の画面で、検索していないときだけ
function tail(list, query) {
  if (list || query.trim()) return [];
  const notice = homeScreenNotice();
  return notice ? [notice] : [];
}

function contentFor(state, people, query, list) {
  const q = query.trim().toLowerCase();
  const note = list ? null : syncNote(state.sync);
  const head = state.me && !list && !q ? [myRow(state.me)] : [];
  if (people.length === 0) {
    if (note) return [note, ...tail(list, q)];
    return [...head, list ? emptyNote('このリストにはまだ人がいません') : emptyAdd(), ...tail(list, q)];
  }
  const matched = q ? people.filter((p) => matches(p, q)) : people;
  if (matched.length === 0) return [...head, emptyNote('一致する連絡先はありません')];
  const sorted = [...matched].sort((a, b) => compareNames(displayName(a), displayName(b)));
  const body = !q && sorted.length > SECTION_THRESHOLD ? sections(state, sorted) : [el('section', {}, ...sorted.map((p) => personRow(p, state)))];
  return [...(note ? [note] : []), ...head, ...body, ...tail(list, q)];
}

// リストの中の人。連絡先でなくても、名前を読めていれば出す。読めなければ公開鍵だけ
function listPeople(state, list) {
  const index = knownPeople(state);
  return (list.pubkeys ?? []).map((key) => index.get(key) ?? { pubkey: key });
}

export function contactsScreen(state, { list = null } = {}) {
  const people = shownPeople(state, list ? listPeople(state, list) : state.contacts);
  const search = el('input', {
    type: 'search',
    placeholder: '検索',
    'aria-label': '連絡先を検索',
    enterkeyhint: 'search',
    autocapitalize: 'off',
    autocorrect: 'off',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const main = el('main', { class: 'page-plain column' });
  const render = () => main.replaceChildren(...contentFor(state, people, search.value, list));
  search.addEventListener('input', render);
  const mic = canDictate() ? el('button', { class: 'search__mic', type: 'button' }, icon('mic')) : null;
  if (mic) dictate(search, mic, list ? `list:${list.d}` : 'contacts');
  render();
  return {
    bodyClass: 'screen screen--plain',
    nodes: [
      nav({
        start: glassCircle({ icon: 'back', label: 'リスト', href: '#/lists' }),
        title: list ? list.title : '連絡先',
      }),
      main,
      el(
        'footer',
        { class: 'dock' },
        el('label', { class: 'glass search', title: '検索（/）' }, icon('search'), search, mic),
        glassCircle({ icon: 'plus', label: '連絡先に追加', key: 'N', onClick: () => openAdd() }),
      ),
    ],
  };
}

