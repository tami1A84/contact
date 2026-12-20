// カメラで QR コードを読む（連絡先の追加の入力欄から）。
// カメラは、読み取りを始めたあいだだけ使い、止めたら必ず切る（ランプを点けたままにしない）。
// 画面は状態から組み直すので、<video> も組み直しで作り直される。映像（MediaStream）は、ここで持って、<video> に入れ直す。
// 読み取りのライブラリ（app/vendor/qr-read.js）は、カメラを使うときに読み込む。
const SCAN_EVERY_MS = 250;
const MAX_SIDE = 480; // 読む画像の長い辺（小さいほど速い。QR コードは、この大きさでも読める）

let reader = null; // app/vendor/qr-read.js（読み込めたら入る）
let readerLoading = null;
let session = null; // { stream, video, canvas, ctx, timer, onText }
let attempt = 0; // 始めた回数。止めるたびに進め、遅れて届いた開始は捨てる

// 失敗の理由（画面に出す文言を決める）：denied（許可されなかった）、unavailable（カメラがない・使えない）、failed（その他）
class ScanError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

// 映像を出す <video>。画面を組み直したら、同じものを入れ直す。読み取りの最中でなければ null
export function scanVideo() {
  return session?.video ?? null;
}

// 読み取りを始める。読めた文字は onText へ渡す（onText の中で止めてよい）。
// 始められたら true。途中で止めたときは false。
export async function startScan(onText) {
  const media = navigator.mediaDevices;
  if (!media?.getUserMedia) throw new ScanError('unavailable');
  const current = (attempt += 1);
  // 押した処理の中で、カメラの許可を求める（Safari は、操作の中でないと開けないことがあるため）。ここまでに await はない
  let stream;
  try {
    stream = await media.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  } catch (error) {
    throw new ScanError(reasonOf(error));
  }
  if (current !== attempt) {
    stopTracks(stream);
    return false;
  }
  try {
    await loadReader();
  } catch {
    stopTracks(stream);
    throw new ScanError('failed');
  }
  if (current !== attempt) {
    stopTracks(stream);
    return false;
  }
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.srcObject = stream;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  session = { stream, video, canvas, ctx, onText, timer: setInterval(readFrame, SCAN_EVERY_MS) };
  video.play().catch(() => {});
  return true;
}

// 止める。読み取りを始めていなければ何もしない
export function stopScan() {
  attempt += 1;
  if (!session) return;
  clearInterval(session.timer);
  stopTracks(session.stream);
  session.video.srcObject = null;
  session = null;
}

function readFrame() {
  const current = session;
  if (!current || !reader) return;
  const { video, canvas, ctx } = current;
  // 画面を組み直すと、<video> は一度止まるので、また始める
  if (video.paused) video.play().catch(() => {});
  if (video.readyState < video.HAVE_CURRENT_DATA || video.videoWidth === 0) return;
  const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const text = reader.readQr(data, canvas.width, canvas.height);
  if (text !== null) current.onText(text);
}

function loadReader() {
  readerLoading ??= import('./vendor/qr-read.js').then(
    (mod) => {
      reader = mod;
    },
    (error) => {
      readerLoading = null;
      throw error;
    },
  );
  return readerLoading;
}

function stopTracks(stream) {
  for (const track of stream.getTracks()) track.stop();
}

function reasonOf(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'unavailable';
    default:
      return 'failed';
  }
}
