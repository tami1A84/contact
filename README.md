# 連絡先

<img src="icons/apple-touch-icon.png" alt="" width="72" align="right">

Nostr でつながっている人たちを入れておく、静かな住所録です。
iPhone の Safari でホーム画面に追加して、アプリと同じように使えます。

**https://www.ncontacts.xyz/**

<p align="center">
  <img src="docs/screenshots/iphone-contacts.png" alt="iPhone で開いた連絡先の一覧" width="300">
</p>

## できること

- **パスキーで始める** — Face ID などのパスキーで、Nostr の鍵を作ってこの端末に保存します。パスワードはありません。
- **連絡先** — フォローしている人（kind:3）を、名前の順に並べます。右の索引で頭の文字へ移動でき、検索もできます。
- **リスト** — 公開リスト（kind:30000）を、人数と一緒に出します。「自分だけ」のリストは中身が暗号化されているので読まず、人数は「—」で出します。
- **カード** — 人を開くと、名前と写真、Nostr ID、ライトニングアドレス、ウェブサイト、自己紹介、入っているリストを出します。
- **マイカード › 鍵とセキュリティ** — 秘密鍵の取り込み・書き出し、この端末からのログアウトと削除。

## 画面

| はじめの画面 | リスト | 連絡先 |
| :-: | :-: | :-: |
| <img src="docs/screenshots/welcome.png" alt="パスキーで始める・ログインする画面" width="240"> | <img src="docs/screenshots/lists.png" alt="すべての連絡先、公開リスト、自分だけのリスト" width="240"> | <img src="docs/screenshots/contacts.png" alt="名前の順に並んだ連絡先と索引" width="240"> |

| カード | 鍵とセキュリティ |
| :-: | :-: |
| <img src="docs/screenshots/card.png" alt="人のカード。アクションとプロフィールの項目" width="240"> | <img src="docs/screenshots/keys.png" alt="秘密鍵の取り込み・書き出し、ログアウト、削除" width="240"> |

いちばん上は、オーナーの iPhone で撮った実際の画面です。
上の表の画面は、架空の人とリストを入れて Chromium（iPhone 15 の表示幅）で撮りました。`npm run screenshots` で撮り直せます。

## 鍵とリレーの扱い

- 秘密鍵は、この端末の外に送りません。パスキー（WebAuthn の PRF）で暗号化して、この端末に保存します（[nosskey-sdk](https://www.npmjs.com/package/nosskey-sdk)）。
- 今のところ、リレーからは**読むだけ**です。送るのは `REQ` と `CLOSE` だけで、`EVENT` は送りません。
- 受け取ったイベントは、id と署名を確かめてから使います。
- 読み先は、相手の関係リスト（kind:10002、インデクサーは `wss://directory.yabu.me`）にある読み先です。取れなければ `wss://yabu.me` を使います。
- 新しいパスキーを作れるのは、本番のドメイン（www.ncontacts.xyz）と localhost だけです。パスキーは作ったドメインに紐づきます。

## 開発

ビルドはありません。`index.html` と `app/` の ES モジュールを、そのまま配信します。

```sh
npm install
npm run serve        # http://localhost:4173/
npm test             # 単体テスト（node --test）と e2e（Playwright、Chromium）
```

| コマンド | すること |
| --- | --- |
| `npm run serve:lan` | 同じ Wi-Fi の端末から `http://<このPCのIP>:4180/` で開く。http なので、パスキーと Service Worker は動きません |
| `npm run icons` | `icons/app-icon-source.jpg` から、アプリのアイコン一式を作り直す |
| `npm run screenshots` | README の画面（`docs/screenshots/`）を撮り直す |
| `npm run vendor` | 署名の確認とパスキーに使う `app/vendor/nostr.js` を作り直す |
| `npm run sync:tokens` | デザインのトークンを `.ghost/materials/tokens.css` からコピーする |

- Chromium の場所は `CHROMIUM_PATH` で指定できます（例：`CHROMIUM_PATH=/usr/bin/chromium npm test`）。
- パスキーは https か localhost でだけ動きます。e2e は `http://localhost:4173` で、Chromium の仮想の認証器を使います。
- デザインのガイドは `.ghost/` にあります。画面や文言を変える前に読んでください（手順は [AGENTS.md](AGENTS.md)）。

## ライセンス

[The Unlicense](LICENSE)（パブリックドメイン）
