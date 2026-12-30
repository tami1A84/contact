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
- アイコンは `npm run icons` で作り直す（Chromium で描画。`CHROMIUM_PATH` で実行ファイルを指定）。ホーム画面とタブのアイコンは白い地を残さず（オーナーの依頼、2026-12-23）、`.ghost/materials/app-icon-square.jpg`・`app-icon-maskable.jpg` から書き出す。アプリの中の画面の絵（`icons/art-192.png`）は元の絵 `icons/app-icon-source.jpg` から。
- 署名の確認に使う `app/vendor/nostr.js` は `npm run vendor` で作り直す（元は `scripts/vendor.entry.mjs`。依存は `@noble/curves`、`@noble/hashes`、`nosskey-sdk` で、どれも devDependencies）。`app/relay-list.js` はリレー一覧を、id と署名を確かめてから使う。
- QRコードは、マイカードの「QRコード」（作る）と、連絡先の追加の入力欄のカメラ（読む）で使う。`app/vendor/qr-write.js` は `npm run vendor:qr` で作り直す（元は `scripts/vendor-qr-write.entry.mjs`、依存は `qrcode`（MIT））。`app/vendor/qr-read.js` も同じ `npm run vendor:qr` で作り直す（元は `scripts/vendor-qr-read.entry.mjs`、依存は `jsqr`（Apache-2.0））。どちらも、使うときに読み込む（`app/qr.js`、`app/qr-scan.js`）。カメラは読み取りを始めたあいだだけ使い、止めたら切る。読めた Nostr ID は入力欄に入れるだけで、書くのは「追加」を押したときだけ（書き込みの流れは変えない）。
- リレーからの読み込み（`app/account.js`、`app/sync.js`）は読むだけです。送るのは REQ と CLOSE だけで、EVENT は送りません。受け取ったイベントは `app/events.js` で id と署名を確かめ、頼んだ条件に合うものだけ使います。
- 書き込み（連絡先の追加・削除、リストの作成・入れ替え。オーナーの決定、2026-12-19）は、`app/write-actions.js`（画面の操作）→ `app/write.js`（最新を取り直し、差分だけを当て、人数の確認、署名の結果を確かめる）→ `app/publish.js`（EVENT を送る）の一本の流れだけを通します。送る先は、ご自身の書き込み先（kind:10002 の write）と `wss://yabu.me`。yabu.me は、ご自身の一覧に入っていなくても送ります。インデクサー `wss://directory.yabu.me` には送りません。書く前に最新を読むのも、同じ送り先からです（オーナーの指示、2026-12-19 20:43）。「自分だけ」のリストは、今は作らず、表示もしません（オーナーの指示）。
- 読み先は、相手の関係リスト（kind:10002）の読み先。関係リストは、アグリゲーターの5か所（`app/relay-list.js` の `INDEXER_RELAYS`、ガイド：foundation.family）にまとめて聞き、いちばん新しいものを使う（オーナーの依頼、2026-12-27）。取れなければ `wss://yabu.me`。ご自身の一覧（0・3・30000）は、読み先と書き先の両方から読みます（書いたものは書き先にだけ届くため）。「自分だけ」のリストは中身が暗号化されているので読まず、人数は「—」で出します。
- 端末に保存する連絡先（`app/cache.js`、IndexedDB。ガイド：platform.safari）は、受け取ったときに形・id・署名を確かめたイベントだけを入れます（`app/account.js` の `mergeAccountEvents`）。起動したらまず保存を出し（`app/sync.js` の `showCachedAccount`、読み出しは500ミリ秒まで待つ）、リレーの返事で置き換えます。読むときは形と id だけ確かめます（署名を読むたびに確かめると、表示が遅れるため）。保存したものは、書き込みの元にしません（書く前に、リレーから読み直します）。連絡先の人の名前と写真（kind:0）は、開くたびに全員を読み直さず、リレーごと・人ごとに、前に読んだところ（保存の `places`）より新しい分だけを頼みます（`app/profile-places.js`。6時間重ね、24時間に一度は全部読み、EOSE まで返ったときだけ進めます）。ログアウトと、この端末からの削除で、その鍵の保存を消します。
- 読み込みの e2e（`tests/e2e/reads.spec.mjs`）は、リレーを `page.routeWebSocket` で代わりに立てて、署名済みのイベントを返します。パスキーの e2e は、起動後の読み込みがつながらないようにしてあります。保存からの表示は `tests/e2e/cache.spec.mjs` で確かめます。
- 鍵の管理（「マイカード › 鍵とセキュリティ」）：ログアウトは `clearCurrentKeyInfo()`（登録簿は残す）。この端末からの削除は `removeKeyInfo(pubkey, credentialId)`（パスキーは消えない）。`clearStoredKeyInfo()` は全部消すので使わない。
- 既存の秘密鍵の取り込みは wrap（`createPasskey` のあと `importNostrKey`）。バックアップのファイルを保存するまで完了にしない。取り込むまで、鍵はこの端末に残さない。秘密鍵の文字は、読んだあとすぐに入力欄を空にし、画面にも状態にも残さない。
- 秘密鍵の書き出し（「鍵とセキュリティ」›「秘密鍵を書き出す」）：警告を出してから、Face IDで確認して表示する。表示の前に SDK のキャッシュを消す（`clearAllCachedKeys()`）ので、確認は毎回ある。値は表示のためだけに `app/keys.js` の変数に置き、状態にも保存にも残さない。閉じる・画面を離れる・アプリを隠すと消す。コピーはボタンでだけ行う。
- 初回の画面とサインインは、@twig の4つのアプリで同じ形・順・言葉にする（オーナーの依頼、2026-12-22。`.ghost/flow.passkey-signin.md` の「4つのアプリで共通」）。初回の画面は「パスキーで始める」と「既存のキーではじめる」の2つだけ。「既存のキーではじめる」のシートに「パスキーでサインイン」「バックアップのファイルで入る」「秘密鍵を取り込む」を置く。「秘密鍵を取り込む」を押すと、「鍵とセキュリティ」と同じ取り込みのシート（`screens/keys.js` の `importSheet`）が開く（オーナーの依頼、2026-12-19）。nsec の入力は、そのシートの中だけに置く。「鍵とセキュリティ」からも同じシートで取り込める。端末に残っている鍵で入るときも、`useAccount()` で今の鍵にする（ログアウトのあとの再ログインで、今の鍵が消えたままにならないように）。
- 本番は `npm run build`（`scripts/build.mjs`）で `dist/` に組み立てる。`app/` の JS を少数にまとめ、CSS と一緒に名前へハッシュを付けて `assets/` で配る（`scripts/bundle.mjs`。ポストと同じ中身）。まとめるのは `index.html` が読むものだけなので、新しい CSS は `index.html` に書く。配るファイルは `scripts/build.mjs` の一覧。手元（`npm run serve`）とテストは、`app/` のまま動く。
- Vercel には `.vercelignore` で、テスト・ガイド・AGENTS.md をデプロイしない。反映されたかは、再デプロイのあと `/AGENTS.md` が 404 になるかで確かめる。
- 実機（iPhone 12 mini など）で見るときは `npm run serve:lan` を使う（同じ Wi-Fi から `http://<このPCのIP>:4180/`）。http なので Service Worker とホーム画面への追加は動かない。表示と操作の確認だけに使う。
- パスキーは https か localhost でだけ動く（IPアドレスの場所では作れない）。`npm run serve:lan` の http では、初回の画面が「https でつないだときだけ使えます」と出す。実機でパスキーを確かめるには https の場所が要る（場所を決めるのはオーナー）。
- 新しいパスキーを作ってよいのは、本番のドメイン（`app/origin.js` の `PRODUCTION_HOST`）と localhost だけ（オーナーの決定、2026-12-19）。ほかの場所では作らず、何も出さない（オーナーの依頼、2026-12-19）。rpId は今のホスト名のまま。
- atwig.xyz への引っ越し（オーナーの決定、2026-12-21、issue #20）：4つのアプリを contact・message・post・relay の .atwig.xyz にまとめる。`contact.atwig.xyz` で動くときだけ、rpId を `atwig.xyz`（4つで共通のパスキー）にし、パスキーを作ってよい場所にも入れる。ほかのアプリへのリンク（メッセージ・ノート）と追加のリンクも atwig.xyz のサブドメインに向ける（`app/origin.js` の `appOrigin`）。今のドメインでの動きは変えない。今のドメインで作ったパスキーは atwig.xyz では使えないので、移るときは秘密鍵を書き出して取り込む。
- パスキーの流れは `app/passkey.js`（SDKの操作）と `app/signin.js`（画面の状態）に分ける。起動時の確認は `isPrfSupported()` を使わない。パスキーが1つもない端末では false になり、新しく始める人を止めてしまう。代わりに `getClientCapabilities()` で見て、PRF の不足は作る・開くときに伝える。
- パスキーの e2e（`tests/e2e/passkey.spec.mjs`）は Chromium の仮想の認証器（CDP の WebAuthn）で動かす。baseURL は `http://localhost:4173`（127.0.0.1 では WebAuthn が使えない）。
- シートは `<dialog>` と `showModal()` で作る（`components.js` の `sheet()`。開くのは `main.js` の `openSheets()`）。
- テストは `npm test`（単体＋Playwright、Chromium で iPhone の表示幅）。WebKit はこのホストでは起動できないので、Safari 固有の確認（View Transitions、ガラス、入力欄の拡大）は実機で行う。
- 詳細画面のアクションボタンのうち、メッセージは、メッセージのアプリのその人との会話（`https://www.nmessage.xyz/#/c/<npub>`、contact.atwig.xyz では `https://message.atwig.xyz/#/c/<npub>`）を開く（オーナーの依頼、issue #20。`app/message-link.js`）。連絡先の中から送る機能は、メッセージのアプリと会話がそろわなかったため廃止した（オーナーの決定、2026-12-21）。連絡先の中に送る画面を作らない。Zap は、アプリの中で送る（送る画面を開く。金額は数字で入れる（既定の金額はない）。画面では BIP 177 に合わせて sats とは書かず、整数の前に ₿ を付ける（₿1 = 1 sat。ポストと同じ。オーナーの依頼、2026-12-26）。ひとこと200字まで。送るたびに Face ID で確認する。払いは NWC、なければ WebLN、どちらもなければ請求書をコピーする。issue #21）。ノートは Post でその人へのメンションを入れた新規ポスト（`https://www.npost.xyz/#/person/<公開鍵の16進>/compose`。閉じればその人のページ。issue #20）を開き、アイコンは Post のアイコンにする（オーナーの依頼、issue #23）。連絡先カードの「共有」は、Nostr ID（npub）の文字列をコピーするだけ（共有シートは使わない。オーナーの依頼、issue #22）。マイカードの「共有」は、追加のリンクを共有シートに渡す（使えないときはコピー。issue #18）。Zap は黄色にせず、ほかのボタンと同じ色にする（`--zap` は使わない）。
- 鍵・署名・公開範囲・フォローリストの書き込みは、ガイドに書かれていない判断を実装する前に人間に確認する。
- 4つのアプリ（連絡先・メッセージ・ポスト・リレー）で共通にする部品と決まり（鍵とパスキー、人の表し方、時刻、言葉、コピー、リレー、シート、アイコン、トークン）は `.ghost/foundation.family.md` にある。4つに同じ文で置くので、1つを変えるときは4つを一緒に変える（オーナーの依頼、2026-12-22）。共通部品のコピー（同じ名前のファイル）を直すときは、同じ部品を持つアプリのコピーも同じに直す。
- パソコン（マウスとキーボード）での画面は `.ghost/foundation.desktop.md`。9つのアプリで同じ決まり（前半）と、このアプリの分け方（最後の節）がある。リスト・連絡先・カードの列に分ける（`app/panes.js`・`app/main.js` の `paintDesk`）、キーは `app/shortcuts.js`。スタイルは `app/desktop.css` だけに書き、マウスの画面にだけ読む。iPhone の画面は変えない（オーナーの依頼、2026-12-26）。
- 検索欄のマイクは `app/dictate.js`（決まりは `.ghost/platform.safari.md` の「検索のマイク」）。連絡先・ポストは `app/dictate.js`、メッセージ・リレー・カレンダーは `src/lib/dictate.ts` で、中身は同じ。直すときは、5つとも同じに直す（オーナーの依頼、2026-12-29）。
