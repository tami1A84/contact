// この端末だけに保存する、リストの並べ替えの順番と、消したリストの記録（flow.contacts-write）。
// 並べ替えは端末に保存する（別の端末には届かない）。削除は kind:5 を送るが、この端末では読み直しても出さないように覚える。
// 鍵ごとに分ける（同じ端末で別の鍵に入っても混ざらない）。保存できない環境では、画面の上だけで変わる。
import { getState, setState } from './store.js';

const KEY_PREFIX = 'contacts.lists.';
const ID_MAX = 64;

function storageOrNull() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const idsOf = (value) =>
  Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item.length > 0 && item.length <= ID_MAX) : [];

// 保存されている順番と、消したリストの記録。壊れている・読めないときは、空として扱う
export function readLocalLists(pubkey, storage = storageOrNull()) {
  try {
    const raw = storage?.getItem(KEY_PREFIX + pubkey);
    if (!raw) return { order: [], deleted: [] };
    const data = JSON.parse(raw);
    return { order: idsOf(data?.order), deleted: idsOf(data?.deleted) };
  } catch {
    return { order: [], deleted: [] };
  }
}

function writeLocalLists(pubkey, data, storage) {
  try {
    storage?.setItem(KEY_PREFIX + pubkey, JSON.stringify(data));
  } catch {
    // 保存できなくても、この場の画面には反映する（次に開くと元に戻る）
  }
}

// 消したリストを覚える。この端末では、読み直しても出さない
export function rememberDeletedList(pubkey, d, storage = storageOrNull()) {
  const local = readLocalLists(pubkey, storage);
  if (local.deleted.includes(d)) return;
  writeLocalLists(pubkey, { order: local.order.filter((id) => id !== d), deleted: [...local.deleted, d] }, storage);
}

// 画面に出す形：消したものを外し、保存した順番に並べる。順番に無いもの（作ったばかりのもの、ほかの端末で作ったもの）は、
// 後ろに、もとの順のまま続ける
export function applyLocalLists(lists, { order = [], deleted = [] } = {}) {
  const gone = new Set(deleted);
  const rank = new Map(order.map((d, index) => [d, index]));
  const kept = lists.filter((list) => !gone.has(list.d));
  const ranked = kept.filter((list) => rank.has(list.d)).sort((a, b) => rank.get(a.d) - rank.get(b.d));
  const rest = kept.filter((list) => !rank.has(list.d));
  return [...ranked, ...rest];
}

// 順番の中で、from の行を to の位置へ動かす。動かさないときは、同じ配列を返す
export function moveInOrder(order, from, to) {
  if (from === to || !Number.isInteger(from) || !Number.isInteger(to)) return order;
  if (from < 0 || to < 0 || from >= order.length || to >= order.length) return order;
  const next = [...order];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// 公開リストの並べ替え（編集モードのつまみ・矢印キーから呼ぶ）。順番を端末に保存し、画面にもすぐ反映する
export function reorderPublicLists(from, to, storage = storageOrNull()) {
  const { me, lists } = getState();
  if (!me) return;
  const shown = lists.filter((list) => !list.isPrivate).map((list) => list.d);
  const next = moveInOrder(shown, from, to);
  if (next === shown) return;
  const local = readLocalLists(me.pubkey, storage);
  writeLocalLists(me.pubkey, { order: next, deleted: local.deleted }, storage);
  setState({ lists: applyLocalLists(lists, { order: next, deleted: local.deleted }) });
}
