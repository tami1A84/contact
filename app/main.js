// 起動と画面の切り替え。ハッシュが変わるたびに画面を組み直し、進む・戻るの向きで遷移を変える。
import { getState, subscribe } from './store.js';
import { directionBetween, parseRoute } from './router.js';
import { hexFromNpub } from './bech32.js';
import { welcomeScreen } from './screens/welcome.js';
import { listsScreen } from './screens/lists.js';
import { contactsScreen } from './screens/contacts.js';
import { cardScreen } from './screens/card.js';
import { notFoundScreen } from './screens/notfound.js';

const app = document.getElementById('app');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const scrollMemory = new Map();
let currentRoute = null;
let currentHash = null;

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
  const profile = state.contacts.find((p) => p.pubkey === pubkey);
  if (!profile) return notFoundScreen();
  return cardScreen(state, { profile, isMe: false, backHref: '#/contacts' });
}

function build(route, state) {
  switch (route.name) {
    case 'root':
      return state.me ? listsScreen(state) : welcomeScreen();
    case 'welcome':
      return welcomeScreen();
    case 'lists':
      return listsScreen(state);
    case 'contacts':
      return contactsScreen(state);
    case 'list': {
      const list = state.lists.find((l) => l.d === route.d);
      return list ? contactsScreen(state, { list }) : notFoundScreen();
    }
    case 'me':
      return state.me ? cardScreen(state, { profile: state.me, isMe: true, backHref: '#/lists' }) : welcomeScreen();
    case 'card':
      return buildCard(route, state);
    default:
      return notFoundScreen();
  }
}

function render(route, direction, { animate }) {
  const update = () => {
    try {
      if (currentHash !== null) scrollMemory.set(currentHash, window.scrollY);
      const { bodyClass, nodes } = build(route, getState());
      document.body.className = bodyClass;
      app.replaceChildren(...nodes);
      window.scrollTo(0, direction === 'back' ? (scrollMemory.get(location.hash) ?? 0) : 0);
      currentHash = location.hash;
    } catch (error) {
      console.error(error);
    }
  };
  if (animate && direction !== 'init' && document.startViewTransition && !reduceMotion.matches) {
    document.documentElement.dataset.nav = direction;
    const transition = document.startViewTransition(update);
    // 続けて画面が変わったときの中断は想定内なので、未処理の拒否として残さない
    for (const settled of [transition.ready, transition.finished, transition.updateCallbackDone]) {
      settled.catch(() => {});
    }
  } else {
    update();
  }
}

window.addEventListener('hashchange', () => {
  const route = parseRoute(location.hash);
  const direction = directionBetween(currentRoute, route);
  currentRoute = route;
  render(route, direction, { animate: true });
});

subscribe(() => {
  currentRoute = parseRoute(location.hash);
  render(currentRoute, 'none', { animate: false });
});

currentRoute = parseRoute(location.hash);
render(currentRoute, 'init', { animate: false });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // オフライン対応は任意。登録に失敗しても画面は使える
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
