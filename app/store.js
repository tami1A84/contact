// 画面が読む状態。リレーから読んだ内容は sync.js が入れる。sync は読み込みの状態（読んでいる・読めなかった）。
// people は連絡先とリストの中の人（連絡先でない人も入る）。
// keys は鍵とセキュリティの状態（開いているシート、処理中、取り込んだ鍵のバックアップ待ち）。
// signin は初回の画面の状態：対応の確認、処理中、選ぶシートの中身、通知（flow.passkey-signin）。
// write は連絡先とリストの書き込みの状態：開いているシート、送信中の相手、理由、人数の確認（flow.contacts-write）。
// listsEditing は、リスト画面の「編集」を開いているか（リストの名前を変える。押して「完了」で閉じる）。
const listeners = new Set();
let state = Object.freeze({
  me: null,
  contacts: [],
  people: [],
  lists: [],
  listsEditing: false,
  signin: Object.freeze({ support: 'checking', busy: false, notice: '', choice: null }),
  sync: Object.freeze({ status: 'idle' }),
  keys: Object.freeze({ sheet: null, busy: false, notice: '', pending: null, saved: false }),
  write: Object.freeze({ sheet: null, pubkey: null, listId: null, pending: null, notice: '', shrink: null }),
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

// 公開鍵から人を引けるようにする（自分・連絡先・リストの中の人）。ないときは、呼び出し側で公開鍵だけにする
export function knownPeople(current) {
  const index = new Map();
  for (const profile of [current.me, ...current.contacts, ...current.people]) {
    if (profile && !index.has(profile.pubkey)) index.set(profile.pubkey, profile);
  }
  return index;
}
