# AGENTS.md

「連絡先」は、iPhoneのSafari（ホーム画面Webアプリ）向けのNostr連絡先クライアントです。

## デザインとブランド

UI、コピー、鍵や署名の流れを作る前に、必ず ghost のガイドを読んでください。

```sh
npx @design-intelligence/ghost gather "<これからやること>"
npx @design-intelligence/ghost pull <当てはまるID…>
```

- トークンの出どころは `.ghost/materials/tokens.css` だけです。
- 3画面の見本は `.ghost/materials/example.screens.html` にあります。
- 変更したら `npx @design-intelligence/ghost review` でチェックを確認してください。
- ガイドに書かれていない、鍵・署名・公開範囲・フォローリストの書き込みに関わる判断は、実装する前に人間に確認してください。

## 開発（実装の手順）

- 実装の前に `npx @design-intelligence/ghost gather "<やること>"` → `pull <ID…>` でガイドを読む。変更後は `ghost validate` と `ghost review`。
- 色・角丸・余白・時間は `app/app.css` で `tokens.css` の名前だけを使う。`app/tokens.css` は `.ghost/materials/tokens.css` のコピーなので直接編集しない（`npm run sync:tokens`）。
- アイコンは `npm run icons` で作り直す（Chromium で描画。`CHROMIUM_PATH` で実行ファイルを指定）。
- 署名の確認に使う `app/vendor/nostr-verify.js` は `npm run vendor` で作り直す（元は `scripts/nostr-verify.entry.mjs`、依存は `@noble/curves` と `@noble/hashes`）。`app/relay-list.js` はリレー一覧を、id と署名を確かめてから使う。
- 実機（iPhone 12 mini など）で見るときは `npm run serve:lan` を使う（同じ Wi-Fi から `http://<このPCのIP>:4180/`）。http なので Service Worker とホーム画面への追加は動かない。表示と操作の確認だけに使う。
- テストは `npm test`（単体＋Playwright、Chromium で iPhone の表示幅）。WebKit はこのホストでは起動できないので、Safari 固有の確認（View Transitions、ガラス、入力欄の拡大）は実機で行う。
- 詳細画面のアクションボタン（メッセージ・Zap・共有・ノート）は見た目だけにして、機能は付けない。Zap は黄色にせず、ほかのボタンと同じ色にする（`--zap` は使わない）。
- 鍵・署名・公開範囲・フォローリストの書き込みは、ガイドに書かれていない判断を実装する前に人間に確認する。
