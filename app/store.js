// 画面が読む状態。外部データ（リレー、パスキー）はまだ入れていない。次の段階で、ここに流し込む。
const listeners = new Set();
let state = Object.freeze({ me: null, contacts: [], lists: [] });

export function getState() {
  return state;
}

export function setState(patch) {
  state = Object.freeze({ ...state, ...patch });
  for (const listener of listeners) listener(state);
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
