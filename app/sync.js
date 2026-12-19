// リレーの読み込みの結果を、画面が読む状態に入れる。古い読み込みの結果は捨てる。
import { getState, setState } from './store.js';
import { loadAccount } from './account.js';
import { applyLocalLists, readLocalLists } from './list-local.js';

let latestRun = 0;

export async function syncAccount(options = {}) {
  const { me } = getState();
  if (!me) return;
  const run = ++latestRun;
  setState({ sync: { status: 'loading' } });
  let result;
  try {
    result = await loadAccount(me.pubkey, options);
  } catch {
    result = { ok: false };
  }
  const current = getState();
  if (run !== latestRun || current.me?.pubkey !== me.pubkey) return;
  if (!result.ok) {
    setState({ sync: { status: 'error' } });
    return;
  }
  // この端末の順番と、消したリストの記録を当てる（消したものは出さず、並べ替えは保存した順に）
  setState({
    me: result.me,
    cardOf: result.hasCard ? result.me.pubkey : null,
    contacts: result.contacts,
    people: result.people,
    lists: applyLocalLists(result.lists, readLocalLists(me.pubkey)),
    sync: { status: 'done' },
  });
}
