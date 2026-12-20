// マイカードの「QRコード」を描く。Nostr ID を、白い地に暗い色の QR コードにする。
// 色はモードに関係なく同じ（読み取りのため。CSS の .qr を見る）。作るためのライブラリは、初めて使うときに読み込む。
const SVG_NS = 'http://www.w3.org/2000/svg';
const QUIET_ZONE = 4; // 規格の余白（モジュール4つ分）

let writer = null; // app/vendor/qr-write.js（読み込めたら入る）
let loading = null;

// 箱を作る。ライブラリが読み込めていれば、すぐに描く。まだなら、読み込んだときに描く（組み直しで作り直されても、描けるように）
export function qrBox(text, label) {
  const box = document.createElement('div');
  box.className = 'qr';
  if (writer) {
    box.append(qrSvg(text, label));
  } else {
    box.dataset.qrText = text;
    box.dataset.qrLabel = label;
    box.setAttribute('aria-busy', 'true');
    loadWriter();
  }
  return box;
}

function qrSvg(text, label) {
  const { size, isDark } = writer.qrMatrix(text);
  const total = size + QUIET_ZONE * 2;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${total} ${total}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('shape-rendering', 'crispEdges');
  let d = '';
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (isDark(row, col)) d += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`;
    }
  }
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

// 読み込みが終わったら、まだ描いていない箱（画面の中にあるもの）に描く
function loadWriter() {
  loading ??= import('./vendor/qr-write.js').then(
    (mod) => {
      writer = mod;
      for (const box of document.querySelectorAll('[data-qr-text]')) {
        box.replaceChildren(qrSvg(box.dataset.qrText, box.dataset.qrLabel));
        delete box.dataset.qrText;
        delete box.dataset.qrLabel;
        box.removeAttribute('aria-busy');
      }
    },
    () => {
      loading = null;
      for (const box of document.querySelectorAll('[data-qr-text]')) {
        delete box.dataset.qrText;
        delete box.dataset.qrLabel;
        box.removeAttribute('aria-busy');
        box.textContent = 'QRコードを作れませんでした。少し待ってから、開き直してください。';
      }
    },
  );
  return loading;
}
