// app/vendor/qr-write.js の元。マイカードの「QRコード」を作る（Nostr ID を、白い地に暗い色で描く）。
// 変えたら `npm run vendor:qr` で作り直す。依存は qrcode（MIT）。
import QRCode from 'qrcode';

// 誤り訂正は M（約15%まで読める）。黒い（暗い）モジュールかどうかだけを返す
export function qrMatrix(text) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = modules.size;
  return {
    size,
    isDark: (row, col) => Boolean(modules.get(row, col)),
  };
}
