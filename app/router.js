// #/ で始まるハッシュの経路。画面の深さは、戻る先が親かどうかを決めるために使う（向きは history.js が決める）。
const DEPTH = { root: 0, welcome: 0, lists: 0, contacts: 1, list: 1, notFound: 1, add: 1, card: 2, me: 2, keys: 3, profileEdit: 3 };

function safeDecode(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export function parseRoute(hash) {
  const parts = String(hash || '')
    .replace(/^#/, '')
    .split('/')
    .filter(Boolean)
    .map(safeDecode);
  const [head, arg] = parts;
  if (parts.length === 0) return { name: 'root' };
  if (head === 'welcome' && parts.length === 1) return { name: 'welcome' };
  if (head === 'lists' && parts.length === 1) return { name: 'lists' };
  if (head === 'lists' && parts.length === 2) return { name: 'list', d: arg };
  if (head === 'contacts' && parts.length === 1) return { name: 'contacts' };
  if (head === 'me' && parts.length === 1) return { name: 'me' };
  if (head === 'me' && parts.length === 2 && arg === 'keys') return { name: 'keys' };
  if (head === 'me' && parts.length === 2 && arg === 'edit') return { name: 'profileEdit' };
  if (head === 'p' && parts.length === 2) return { name: 'card', npub: arg };
  // 連絡先に追加するリンク（#/add/<Nostr ID>）。開くと、その Nostr ID を入れた追加の画面が出る（app/add-link.js）
  if (head === 'add' && parts.length === 2) return { name: 'add', npub: arg };
  return { name: 'notFound' };
}

export function directionBetween(from, to) {
  if (!from) return 'init';
  const a = DEPTH[from.name] ?? 0;
  const b = DEPTH[to.name] ?? 0;
  if (b > a) return 'forward';
  if (b < a) return 'back';
  return 'none';
}

// 一つ前の場所（from）が、今の場所（hash）より浅いか。戻るボタンは、そのときだけ履歴を戻る
export function isShallowerThan(from, hash) {
  if (!from) return false;
  return directionBetween(parseRoute(from), parseRoute(hash)) === 'forward';
}
