// リレーの読み込みの結果を、画面が読む状態に入れる。古い読み込みの結果は捨てる。
// 端末に保存した連絡先（IndexedDB。cache.js）は、リレーの返事を待たずに先に出す（showCachedAccount）。
// 読み直したら、保存も新しくする。保存の読み出しは短い時間までしか待たない（遅ければ、保存なしで進む）。
import { getState, setState } from './store.js';
import { assembleAccount, loadAccount, mergeAccountEvents } from './account.js';
import { applyLocalLists, readLocalLists } from './list-local.js';
import { startBlocked, takeBlocked } from './blocked.js';
import { defaultStore, readCache, writeCache } from './cache.js';

const EMPTY = Object.freeze({ own: [], profiles: [] });
export const CACHE_WAIT_MS = 500;
let latestRun = 0;
let persistAsked = false;

// 保存の読み出しを時間で切る。時間内に返事がなければ null
function withTimeout(promise, ms) {
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// 画面に入れる形（自分・連絡先・人・リスト）。リストは、この端末の順番と消したものを当ててから
function screenPatch(pubkey, view) {
  return {
    me: view.me,
    cardOf: view.hasCard ? pubkey : null,
    contacts: view.contacts,
    people: view.people,
    lists: applyLocalLists(view.lists, readLocalLists(pubkey)),
  };
}

// 初回の同期のあとで、保存を消えにくくするよう頼む（ガイド：platform.safari）。一度だけ。結果は使わない
function askPersistenceOnce() {
  if (persistAsked) return;
  persistAsked = true;
  Promise.resolve(globalThis.navigator?.storage?.persist?.()).catch(() => {});
}

// 保存していた連絡先を、先に出す（リレーの返事は待たない）。出せたら true。
// 状態は「cached」にする。まだリレーで確かめていないので、「読み終わって0人」とは見なさない（書き込みの判断は、読み直すまで保守的に）
export async function showCachedAccount(pubkey, { store = defaultStore(), timeoutMs = CACHE_WAIT_MS } = {}) {
  if (getState().me?.pubkey !== pubkey || getState().sync.status !== 'idle') return false;
  startBlocked(pubkey);
  const cached = await withTimeout(readCache(pubkey, store), timeoutMs);
  // 読んでいる間に、人が変わった・読み直しが始まった・読み直しが済んだときは出さない
  if (!cached || getState().me?.pubkey !== pubkey || getState().sync.status !== 'idle') return false;
  const events = mergeAccountEvents(pubkey, cached, EMPTY);
  setState({ ...screenPatch(pubkey, assembleAccount(pubkey, events)), sync: { status: 'cached' } });
  return true;
}

export async function syncAccount(options = {}) {
  const { me } = getState();
  if (!me) return;
  const { store = defaultStore(), ...network } = options;
  startBlocked(me.pubkey);
  const run = ++latestRun;
  setState({ sync: { status: 'loading' } });
  let result;
  try {
    const cached = await withTimeout(readCache(me.pubkey, store), CACHE_WAIT_MS);
    result = await loadAccount(me.pubkey, { ...network, cached });
  } catch {
    result = { ok: false };
  }
  const current = getState();
  if (run !== latestRun || current.me?.pubkey !== me.pubkey) return;
  if (!result.ok) {
    // 読めなかったときは、画面の中身はそのまま（保存していたものが出ていれば、それを残す）
    setState({ sync: { status: 'error' } });
    return;
  }
  // 保存は、画面を待たせずに行う（失敗しても、画面は変わらない）
  void writeCache(me.pubkey, result.events, store);
  askPersistenceOnce();
  setState({ ...screenPatch(me.pubkey, result), sync: { status: 'done' } });
  takeBlocked(result.blocks ?? []);
}
