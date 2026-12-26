// パソコンのキーボード（foundation.desktop）。使うのは、↑↓・Enter・Esc・/・n だけ。
// Enter は、選んでいる行（リンクかボタン）を開く、ブラウザの動きのまま。Esc でシートを閉じるのも、<dialog> の動きのまま。
const TYPING = 'input, textarea, select, video, [contenteditable="true"]';

// 押したキーから、すること（next・prev・back・search・create・leave）を決める。何もしないときは null
export function actionFor(event, { typing = false, dialog = false } = {}) {
  if (dialog || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return null;
  if (typing) return event.key === 'Escape' ? 'leave' : null;
  switch (event.key) {
    case 'ArrowDown':
      return 'next';
    case 'ArrowUp':
      return 'prev';
    case 'Escape':
      return 'back';
    case '/':
      return 'search';
    case 'n':
      return 'create';
    default:
      return null;
  }
}

// 次に選ぶ行の番号。何も選んでいないときは start（見えている最初の行）から。端では止まる
export function nextIndex(length, current, delta, start = 0) {
  if (length === 0) return -1;
  if (current < 0) return Math.min(Math.max(start, 0), length - 1);
  return Math.min(Math.max(current + delta, 0), length - 1);
}

// list：↑↓ で選ぶ行のある場所と、行のセレクター。無い画面（読む画面だけのとき）では null を返し、↑↓ はスクロールに任せる
// opens：選んだ行を、となりの列にそのまま開くか
// back・search・create：押すボタンや入力欄を返す
export function startShortcuts({ list, opens = () => false, back, search, create }) {
  const move = (delta) => {
    const found = list();
    if (!found) return false;
    const rows = [...found.area.querySelectorAll(found.rows)];
    const now = rows.indexOf(document.activeElement);
    const current = now >= 0 ? now : rows.findIndex((row) => row.getAttribute('aria-current') === 'true');
    const visible = rows.findIndex((row) => row.getBoundingClientRect().top >= 0);
    const row = rows[nextIndex(rows.length, current, delta, visible)];
    if (!row) return false;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'nearest' });
    if (opens() && row.getAttribute('aria-current') !== 'true') row.click();
    return true;
  };
  const press = (node) => {
    node?.click();
    return Boolean(node);
  };
  const run = (action, target) => {
    switch (action) {
      case 'next':
        return move(1);
      case 'prev':
        return move(-1);
      case 'back':
        return press(back());
      case 'create':
        return press(create());
      case 'search': {
        const input = search();
        input?.focus();
        input?.select();
        return Boolean(input);
      }
      case 'leave':
        target.blur();
        return true;
      default:
        return false;
    }
  };
  document.addEventListener('keydown', (event) => {
    const target = event.target instanceof Element ? event.target : document.body;
    const action = actionFor(event, { typing: target.matches(TYPING), dialog: Boolean(document.querySelector('dialog[open]')) });
    if (action && run(action, target)) event.preventDefault();
  });
}
