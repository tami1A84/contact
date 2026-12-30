// 起動と画面の切り替え。ハッシュが変わるたびに画面を組み直し、進む・戻るの向きで遷移を変える。
import { getState, knownPeople, setState, subscribe } from './store.js';
import { parseRoute } from './router.js';
import { replaceHash, settle, startHistory } from './history.js';
import { hexFromNpub } from './bech32.js';
import { checkSupport, rememberedMe } from './signin.js';
import { openBlockedWith } from './blocked.js';
import { openOwn } from './passkey.js';
import { tellIfRefused } from './signer.js';
import { watchOtherTabs } from './other-tab.js';
import { followSigner } from './signer-sheets.js';
import { retireLines } from './sockets.js';
import { showCachedAccount, syncAccount } from './sync.js';
import { welcomeScreen } from './screens/welcome.js';
import { listsScreen } from './screens/lists.js';
import { contactsScreen } from './screens/contacts.js';
import { cardScreen } from './screens/card.js';
import { notFoundScreen } from './screens/notfound.js';
import { keysScreen } from './screens/keys.js';
import { writeSheets } from './screens/write-sheets.js';
import { closeSheetOnLeave, openAddFromLink, profileEditOpen, syncProfileEdit } from './write-actions.js';
import { profileEditScreen } from './screens/profile-edit.js';
import { rememberPendingAdd, takePendingAdd } from './add-link.js';
import { followVisualViewport } from './keyboard.js';
import { DESKTOP, THREE, TWO, deskMode } from './panes.js';
import { el } from './dom.js';
import { startShortcuts } from './shortcuts.js';

const app = document.getElementById('app');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const scrollMemory = new Map();
let currentHash = null;
let activeTransition = null; // いま動いている画面の切り替え（View Transitions）

function buildCard(route, state) {
  let pubkey;
  try {
    pubkey = hexFromNpub(route.npub);
  } catch {
    return notFoundScreen();
  }
  if (state.me && state.me.pubkey === pubkey) {
    return cardScreen(state, { profile: state.me, isMe: true, backHref: '#/contacts' });
  }
  const profile = knownPeople(state).get(pubkey);
  if (!profile) return notFoundScreen();
  return cardScreen(state, { profile, isMe: false, backHref: '#/contacts' });
}

function build(route, state) {
  // 鍵がない人には、どの画面のアドレスを開いても初回の画面を出す（一覧などの中身は見せない）
  if (!state.me && route.name !== 'notFound') return welcomeScreen(state);
  switch (route.name) {
    case 'root':
      return state.me ? listsScreen(state) : welcomeScreen(state);
    case 'welcome':
      return state.me ? listsScreen(state) : welcomeScreen(state);
    case 'lists':
      return listsScreen(state);
    case 'contacts':
      return contactsScreen(state);
    case 'list': {
      // 「自分だけ」のリストは表示しない（オーナーの指示）。開いても、一覧は出ない
      const list = state.lists.find((l) => l.d === route.d && !l.isPrivate);
      return list ? contactsScreen(state, { list }) : notFoundScreen();
    }
    case 'me':
      return state.me ? cardScreen(state, { profile: state.me, isMe: true, backHref: '#/contacts' }) : welcomeScreen(state);
    case 'keys':
      return keysScreen(state);
    case 'profileEdit':
      return profileEditScreen(state);
    case 'add':
      // 追加のリンクは、開いたときに追加の画面を出して #/contacts に置き換える（applyAddLink）。ここに来るのは、その途中だけ
      return contactsScreen(state);
    case 'card':
      return buildCard(route, state);
    default:
      return notFoundScreen();
  }
}

// シートは <dialog> を showModal() で開く（組み直したあとに開き直す）
function openSheets() {
  for (const node of app.querySelectorAll('dialog[data-sheet]')) {
    if (!node.open) node.showModal();
  }
}

// ── パソコンの画面（foundation.desktop）：リスト・連絡先・カードを、となり合う列に置く。中身は iPhone の画面と同じもの ──
// どの列も .pane の中に .screen を一つ置く。リストと連絡先の列は、その中でスクロールし、右の画面は文書でスクロールする
const pane = (name) => el('div', { class: `pane pane--${name}` });
const panes = { side: pane('side'), list: pane('list'), main: pane('main') };
let mode = 'one'; // 'one' | 'two' | 'three'（panes.js）
let listRoute = { name: 'contacts' }; // 最後に開いた一覧
let shownList = null; // いま一覧の列に出しているもの（場所と状態）

const isList = (route) => ['root', 'welcome', 'lists', 'contacts', 'list', 'add'].includes(route.name);
const listHref = (route) => (route.name === 'list' ? `#/lists/${encodeURIComponent(route.d)}` : '#/contacts');

function fill(host, { bodyClass, nodes }) {
  const top = host.firstElementChild?.scrollTop ?? 0;
  host.replaceChildren(el('div', { class: bodyClass }, ...nodes));
  return top;
}

// 右に開いている人の行に印を付ける。自分は「マイカード」の行に付ける
function markOpen(route) {
  const href = route.name === 'card' ? `#/p/${route.npub}` : ['me', 'keys', 'profileEdit'].includes(route.name) ? '#/me' : null;
  for (const row of panes.list.querySelectorAll('a.row')) {
    if (href && row.getAttribute('href') === href) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
  }
}

// 組み直した画面の検索に、前の言葉を入れ直す
function keepSearch(before, host) {
  const input = host.querySelector('.search input');
  if (before?.value && input) {
    input.value = before.value;
    input.dispatchEvent(new Event('input'));
  }
  return input;
}

// 一覧の列。人を開いても組み直さない（検索の文字とスクロールの位置を残す）。状態が変わったときは組み直し、どちらも戻す
function paintList(host, route, state) {
  if (shownList && shownList.host === host && shownList.href === listHref(route) && shownList.state === state) return;
  const same = shownList?.host === host && shownList.href === listHref(route);
  const before = same ? host.querySelector('.search input') : null;
  const typing = before !== null && before === document.activeElement;
  const top = fill(host, build(route, state));
  const input = keepSearch(before, host);
  if (typing) input?.focus();
  if (same) host.firstElementChild.scrollTop = top;
  shownList = { host, href: listHref(route), state };
}

function paintDesk(route) {
  const state = getState();
  if (route.name === 'root' || route.name === 'welcome' || route.name === 'lists' || route.name === 'add') route = { name: 'contacts' };
  if (isList(route)) listRoute = route;
  document.body.className = 'desk';
  const columns = mode === 'three' ? [panes.side, panes.list, panes.main] : [panes.side, panes.main];
  const sheets = writeSheets(state);
  if (panes.side.parentNode !== app) shownList = null;
  for (const node of [...app.childNodes]) if (!columns.includes(node)) node.remove();
  if (!columns.every((node) => node.parentNode === app)) app.replaceChildren(...columns);
  app.append(...sheets);

  const focus = document.activeElement?.closest?.('.pane--side') ? document.activeElement.getAttribute('href') : null;
  const top = fill(panes.side, listsScreen(state));
  panes.side.firstElementChild.scrollTop = top;
  panes.side.querySelector(`a.cell[href="${CSS.escape(listHref(listRoute))}"]`)?.setAttribute('aria-current', 'page');
  if (focus) panes.side.querySelector(`a.cell[href="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });

  panes.main.dataset.screen = route.name;
  if (mode === 'three') {
    paintList(panes.list, listRoute, state);
    if (isList(route)) panes.main.replaceChildren(el('div', { class: 'screen screen--plain' }, el('p', { class: 'pane__empty', text: '連絡先が選択されていません' })));
    else fill(panes.main, build(route, state));
    markOpen(route);
  } else if (isList(route)) paintList(panes.main, route, state);
  else {
    shownList = null;
    fill(panes.main, build(route, state));
  }
}

// 初回の画面と、見つからない場所は、列に分けない
function modeFor(route) {
  return getState().me && route.name !== 'notFound' ? deskMode() : 'one';
}

// 画面を組み直す。動きを見せるときは View Transitions で入れ替える。
// ブラウザの戻る（左スワイプ）は、ブラウザが動きを描くので、こちらは重ねず、その場で組み直す。
function render(direction, { animate }) {
  const update = () => {
    try {
      if (currentHash !== null) scrollMemory.set(currentHash, window.scrollY);
      // 組む場所は、組むときの場所で決める（後から動いた切り替えが、前の画面を出さないように）
      const route = parseRoute(location.hash);
      // 編集のページから離れていれば、編集の中身を捨てる。開いたときの続きでだけ出す（直接開いた・読み直したときは、マイカードに戻す）
      syncProfileEdit(route);
      if (route.name === 'profileEdit' && !profileEditOpen()) {
        replaceHash('#/me');
        return;
      }
      mode = modeFor(route);
      if (mode === 'one') {
        delete document.documentElement.dataset.desk;
        const { bodyClass, nodes } = build(route, getState());
        document.body.className = bodyClass;
        // 同じ画面のまま状態が変わっただけなら、検索の言葉を残す（声で入れた言葉が、読み込みの知らせで消えないように）
        const before = currentHash === location.hash ? app.querySelector('.search input') : null;
        // 書き込みのシートは、どの画面の上にも、状態があるときだけ出す（write-actions.js で開く）
        app.replaceChildren(...nodes, ...writeSheets(getState()));
        keepSearch(before, app);
      } else {
        document.documentElement.dataset.desk = mode;
        paintDesk(route);
      }
      openSheets();
      // 列に分けているあいだ、状態が変わっただけなら、右の画面の位置は動かさない
      if (mode === 'one' || currentHash !== location.hash) window.scrollTo(0, direction === 'back' ? (scrollMemory.get(location.hash) ?? 0) : 0);
      currentHash = location.hash;
    } catch (error) {
      console.error(error);
    }
  };
  if (animate && mode === 'one' && direction !== 'init' && document.startViewTransition && !reduceMotion.matches) {
    document.documentElement.dataset.nav = direction;
    const transition = document.startViewTransition(update);
    activeTransition = transition;
    const clear = () => {
      if (activeTransition === transition) activeTransition = null;
    };
    transition.finished.then(clear, clear);
    // 続けて画面が変わったときの中断は想定内なので、未処理の拒否として残さない
    for (const settled of [transition.ready, transition.finished, transition.updateCallbackDone]) {
      settled.catch(() => {});
    }
  } else {
    // 動いている切り替えがあれば終えてから組む（切り替えの絵が古い画面を残さないように）
    activeTransition?.skipTransition?.();
    activeTransition = null;
    update();
  }
}

// 追加のリンク（#/add/<Nostr ID>）。Nostr ID を覚えてから、ハッシュを #/contacts に置き換える（そこで組み直す）。
// 鍵があれば、覚えたものを一度だけ開く（Nostr ID を入れた追加の画面。書き込みは、「追加」を押したときだけ）。
// 置き換えのあとの hashchange では、開いているシートは閉じない（replaced）。だから、ここで開いても残る。
// 鍵がなければ、覚えておき、鍵ができたとき（subscribe の中で）開く。覚えたものは、同じタブの中だけ（add-link.js）。
function applyAddLink() {
  const route = parseRoute(location.hash);
  if (route.name === 'add') {
    rememberPendingAdd(route.npub);
    replaceHash('#/contacts', 'none');
  }
  if (!getState().me) return;
  const npub = takePendingAdd();
  if (npub) openAddFromLink(npub);
}

openBlockedWith((payload) => tellIfRefused(openOwn(payload)));
followSigner();
watchOtherTabs(() => getState().me?.pubkey ?? null);

// 残っている鍵があれば、初回の画面は出さずに一覧へ（Face IDは求めない）
const remembered = rememberedMe();
if (remembered) setState({ me: remembered });

window.addEventListener('hashchange', () => {
  // 向きは、履歴の順番で決める。戻る操作は、画面の深さに関係なく戻る向きに動く。
  // ブラウザの戻る（左スワイプ）は、ブラウザの動きに任せ、ここでその場で組み直す
  const { direction, animate, replaced } = settle();
  // 画面を離れたときは、開いているシートを閉じる（アプリ自身の置き換えでは閉じない）
  if (!replaced) closeSheetOnLeave();
  applyAddLink();
  render(direction, { animate });
});

subscribe(() => {
  // 鍵ができたとき（ログインのあと）、待っている追加のリンクがあれば、その追加の画面を開く
  applyAddLink();
  render('none', { animate: false });
});

const startRoute = parseRoute(location.hash);
if (getState().me && (startRoute.name === 'root' || startRoute.name === 'welcome')) {
  history.replaceState(null, '', '#/lists');
}
// キーボードが出たとき、シートを見えている場所の中に収める（keyboard.js）
followVisualViewport();
startHistory();
// パソコン：ウインドウの幅が変わったら、列の数を替える（foundation.desktop）
for (const query of [DESKTOP, TWO, THREE]) window.matchMedia(query).addEventListener('change', () => render('none', { animate: false }));
// 並べて見ているあいだに一覧から別の人を開いたら、置き換える（一人ずつ履歴に残すと、戻るのに何度も押すことになるため）
panes.list.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const href = event.target.closest?.('a.row')?.getAttribute('href');
  if (!href || !['card', 'me'].includes(parseRoute(location.hash).name)) return;
  event.preventDefault();
  replaceHash(href, 'none');
});
const listPane = () => (mode === 'three' ? panes.list : mode === 'two' ? panes.main : app);
startShortcuts({
  list: () => (listPane().querySelector('.search') ? { area: listPane(), rows: 'a.row' } : null),
  opens: () => mode === 'three',
  back: () => (mode === 'one' ? app : panes.main).querySelector('.nav a.glass--circle[href]'),
  search: () => listPane().querySelector('.search input'),
  create: () => listPane().querySelector('[aria-label="連絡先に追加"]'),
});
// 画面が隠れて戻ったら、これからの読みは新しくつなぐ（iOS は裏に回ると接続を切るため。platform.safari）
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') retireLines();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) retireLines();
});
// 鍵が残っている人は、保存しておいた連絡先をまず出す（ローカルファースト。保存の読み出しは短い時間までしか待たない）
if (remembered) await showCachedAccount(remembered.pubkey);
render('init', { animate: false });
applyAddLink();
checkSupport();
// 鍵が残っている人は、リレーから自分の情報を読み直す（保存も新しくする）
if (getState().me) syncAccount();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // オフライン対応は任意。登録に失敗しても画面は使える
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
