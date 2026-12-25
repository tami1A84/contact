// ブロックした人（@twig のアプリで共通の一覧。blocks.js）。連絡先は読むだけで、書かない。
// ブロックした人は一覧に出さない。連絡先（kind:3）とリストの中身は変えない。
import { getState, setState } from './store.js';
import { BlockBook } from './blocks.js';

// 暗号化した部分を開く鍵の操作（passkey.openOwn）。main.js が起動のときに渡す
let unseal = () => Promise.reject(new Error('no key'));
export function openBlockedWith(fn) {
  unseal = fn;
}

const book = new BlockBook('contacts', (payload) => unseal(payload), () => setState({ blocked: book.people }));
let owner = '';

// 端末に残した一覧をすぐ使う。同じ人なら、何もしない
export function startBlocked(pubkey) {
  if (owner === pubkey) return;
  owner = pubkey;
  book.start(pubkey);
  if (book.people.size || getState().blocked.size) setState({ blocked: book.people });
}

// リレーから読んだ、署名を確かめた一覧。読めなかったとき（空）は、前のまま
export function takeBlocked(events) {
  book.take(events);
}

export function forgetBlocked(pubkey) {
  if (owner === pubkey) {
    owner = '';
    setState({ blocked: new Set() });
  }
  book.forget(pubkey);
}
