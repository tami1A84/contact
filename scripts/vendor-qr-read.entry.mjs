// app/vendor/qr-read.js の元。カメラの画像から QR コードを読む（連絡先の追加）。
// 変えたら `npm run vendor:qr` で作り直す。依存は jsqr（Apache-2.0）。
import jsQR from 'jsqr';

// ImageData の data（RGBA）と幅・高さを受け取り、読めたら文字、読めなければ null。
// 明るい地に暗い色の QR コードだけを読む（反転は試さない。読む回数を抑えるため）
export function readQr(data, width, height) {
  const code = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
  return code ? code.data : null;
}
