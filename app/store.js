// 画面が読む状態。リレーから読んだ内容は sync.js が入れる。sync は読み込みの状態（読んでいる・読めなかった・端末に保存していたものを出している）。
// people は連絡先とリストの中の人（連絡先でない人も入る）。
// blocked は、ブロックした人の公開鍵（@twig のアプリで共通の一覧。blocked.js）。一覧と人数に出さない。
// keys は鍵とセキュリティの状態（開いているシート、処理中、取り込んだ鍵のバックアップ待ち）。
// signin は初回の画面の状態：対応の確認、処理中、選ぶシートの中身、通知（flow.passkey-signin）。
// write は連絡先とリストの書き込みの状態：開いているシート、送信中の相手、理由、人数の確認（flow.contacts-write）。
// listsEditing は、リスト画面の「編集」を開いているか（名前を変える・削除・並べ替え。押して「完了」で閉じる）。
// cardOf は、マイカード（kind:0）が見つかった人の公開鍵。今の人と同じときだけ、マイカードを編集できる（別の人に切り替えたときに残らないように、鍵で持つ）。
const listeners = new Set();
let state = Object.freeze({
  me: null,
  cardOf: null,
  contacts: [],
  people: [],
  blocked: new Set(),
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
// 写真を読み込んでよいのは、自分と、連絡先（kind:3）の人だけ。リストにだけいる人など、ほかの人は頭文字の円（foundation.family）。
// 知らない人の写真を読み込むと、写真のサーバーに「開いた」ことが伝わりうるため
const contactKeysMemo = new WeakMap();
export function mayLoadPicture(current, pubkey) {
  if (current.me && pubkey === current.me.pubkey) return true;
  let keys = contactKeysMemo.get(current.contacts);
  if (!keys) {
    keys = new Set(current.contacts.map((person) => person.pubkey));
    contactKeysMemo.set(current.contacts, keys);
  }
  return keys.has(pubkey);
}

// 一覧に出す人：ブロックした人は出さない
export function shownPeople(current, people) {
  return current.blocked?.size ? people.filter((person) => !current.blocked.has(person.pubkey)) : people;
}

export function knownPeople(current) {
  const index = new Map();
  for (const profile of [current.me, ...current.contacts, ...current.people]) {
    if (profile && !index.has(profile.pubkey)) index.set(profile.pubkey, profile);
  }
  return index;
}
