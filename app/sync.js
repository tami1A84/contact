// リレーの読み込みの結果を、画面が読む状態に入れる。古い読み込みの結果は捨てる。
import { getState, setState } from './store.js';
import { loadAccount } from './account.js';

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
  setState({
    me: result.me,
    contacts: result.contacts,
    people: result.people,
    lists: result.lists,
    sync: { status: 'done' },
  });
}
