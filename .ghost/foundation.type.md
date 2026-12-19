---
for: 文字を含む画面すべて。文字の大きさ、太さ、書体、Dynamic Type。
materials:
  - .ghost/materials/tokens.css
---

## Usage

書体はシステムフォントだけを使う（Webフォントは読み込まない）。iPhoneでは
OS標準の書体になり、日本語はヒラギノで表示される。読み込みが速く、OSと
見分けがつかないことを優先する。

文字の大きさは、ユーザーがiPhoneで設定した文字サイズ（Dynamic Type）に従う。
ルートに `font: -apple-system-body` を指定し、そのほかの大きさはすべて
`rem` で決める。こうすると、設定アプリで文字を大きくすると画面全体が追従する。

文字の階層は、大きさの前に、まず太さと色で作る。補足は小さくするのではなく、
`--label-secondary` にする。

## Rules

- 文字のスタイルは7つだけ：`--text-display`、`--text-headline`、`--text-title`、
  `--text-body`、`--text-label`、`--text-section`、`--text-mono`。
- `html { font: -apple-system-body; }` を指定する。その前に、Safari以外に向けて
  `font-size: 17px` をフォールバックとして書く。
- フォントサイズを `px` で書かない（境界線と固定サイズのアイコンは除く）。
- 入力欄の文字は必ず16px相当以上にする（入力時にSafariが自動で拡大するのを防ぐ）。
  `--text-body` はこれを満たす。
- npub、16進の鍵、リレーURLは `--text-mono` で書き、途中を省略して表示する
  （例：`npub1q3…8xk2`）。
- 日本語の本文の行間は1.45以上。

## Never

- Webフォントや装飾的な見出し書体を足さない。代わりに、システムフォントの太さで強弱をつける。
- 字間を詰めたり、すべて大文字にしたりして英字を「デザインっぽく」しない。代わりに、名前は入力されたとおりに出す。
