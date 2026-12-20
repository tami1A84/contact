// キーボードが出たとき、シート（<dialog class="sheet">）を、見えている場所（visualViewport）の中に収める。
// iPhone の Safari は、キーボードが出てもレイアウトの高さを変えない。シートの下端がキーボードの下に隠れ、
// 画面の下のほうを上へずらして見せることもある。そこで、シートの下端を見えている場所の下端（キーボードの上）に合わせ、
// 高さも見えている場所に合わせる。キーボードが出ていない（見えている場所が画面と同じ）ときは、CSS の既定のまま。
export const SHEET_SHARE = 0.8; // app.css の .sheet の max-height（80dvh）と揃える

// キーボードの分（シートの下端を上げる量）と、シートに使える高さ（px）。キーボードが出ていなければ null。
// ピンチで拡大しているときは、見えている場所の大きさが画面と違うので、合わせない
export function sheetFit(viewport, screenHeight) {
  if (!viewport || viewport.scale !== 1) return null;
  const keyboard = Math.round(screenHeight - viewport.offsetTop - viewport.height);
  if (keyboard <= 0) return null;
  return { keyboard, visible: Math.floor(viewport.height * SHEET_SHARE) };
}

// 見えている場所が変わるたびに、シートの位置と高さを CSS の変数に入れる（app.css の .sheet が使う）
export function followVisualViewport(win = window) {
  const viewport = win.visualViewport;
  if (!viewport) return;
  const style = win.document.documentElement.style;
  const apply = () => {
    const fit = sheetFit(viewport, win.innerHeight);
    if (fit) {
      style.setProperty('--sheet-keyboard', `${fit.keyboard}px`);
      style.setProperty('--sheet-visible', `${fit.visible}px`);
    } else {
      style.removeProperty('--sheet-keyboard');
      style.removeProperty('--sheet-visible');
    }
  };
  viewport.addEventListener('resize', apply);
  viewport.addEventListener('scroll', apply);
  apply();
}
