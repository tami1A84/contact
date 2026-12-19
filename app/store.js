// 画面が読む状態。外部データ（リレー）はまだ入れていない。次の段階で、ここに流し込む。
// signin は初回の画面の状態：対応の確認、処理中、選ぶシートの中身、通知（flow.passkey-signin）。
const listeners = new Set();
let state = Object.freeze({
  me: null,
  contacts: [],
  lists: [],
  signin: Object.freeze({ support: 'checking', busy: false, notice: '', choice: null }),
});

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
