---
for: 画面遷移、シート、押したときの反応、View Transitions。
materials:
  - .ghost/materials/tokens.css
---

## Usage

動きは、状態が変わったこと・場所が移ったことの証拠としてだけ使う。性格は
「落ち着いて、跳ねない」。言葉づかいと同じ温度で、速く始まり、静かに止まる。

画面遷移には、SafariのView Transitions API（`document.startViewTransition`）を使う。
一覧から連絡先カードへ移るとき、行のアバターがカードの大きなアバターへ
つながって動く（共通の `view-transition-name`）。これが、このアプリで
いちばん大切な動き。

## Rules

- 時間は `--dur-fast`、`--dur-normal`、`--dur-slow` の3つ、イージングは `--ease` の1つだけ。
- 押したときは fast。表示・非表示は normal。画面遷移とシートは slow。
- アバターの `view-transition-name` は `avatar-<pubkeyの先頭8文字>` にする。
  同時に2つの要素へ同じ名前を付けない。
- 戻るときは逆向きに動かす（`:root` に方向を表すクラスを付けて切り替える）。
- `startViewTransition` が使えない環境では、遷移せずにそのまま切り替える。
- `prefers-reduced-motion: reduce` のときは、移動も拡大縮小もせず、クロスフェードだけにする。

## Never

- 弾む、揺れる、ループするアニメーションを入れない。代わりに、`--ease` で減速して止める。
- 読み込み中に、行の形をした光の帯（シマー）を流さない。代わりに、キャッシュした
  内容をすぐに出し、届いた差分だけを静かに更新する。
