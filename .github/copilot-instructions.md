# HTML バリデーション プロジェクト用 コンテキストファイル

## ■ プロジェクト概要

指定した URL リストに対して HTML バリデーションを行うコマンドラインツールです。
`html-validate` パッケージを活用し、各 URL の HTML を取得してバリデーション結果をコンソール出力します。
DDoS と誤認されないよう、逐次処理・ディレイ・リトライなどの対策を実装しています。

---

## ■ 技術スタック

- **Node.js**（CommonJS）
- **html-validate**（W3C 準拠の HTML 検証）
- 組み込みモジュール：`http`、`https`、`path`、`fs`
- 実行コマンド：`node html-validate-urls.js`

---

## ■ ディレクトリ構成

```
/
├── html-validate-urls.js  # メインスクリプト
├── urls.json              # バリデーション対象 URL リスト
├── package.json
├── README.md
├── csv/                   # CSV 出力先（YYYYMMDDHHMMホスト名.csv）
└── bu/                    # バックアップファイル置き場
```

---

## ■ 主要モジュール

### html-validate-urls.js
- `fetchHTML(url, redirectCount)` → HTTP/HTTPS で URL の HTML を取得。リダイレクト追跡・タイムアウト付き
- `validateUrl(url)` → 1 URL に対してバリデーションを実行。結果行の配列を返す。429 時はバックオフしてリトライ
- `csvEscape(val)` → CSV フィールドをエスケープ（ダブルクォート・カンマ対応）
- `writeCsv(rows, urls)` → バリデーション結果を `csv/YYYYMMDDHHMMホスト名.csv` に書き出す（ホスト名は `urls` の先頭 URL から取得）
- `waitWithJitter()` → 基本ディレイ + ランダムジッターで待機
- `main()` → `urls.json` を読み込み、逐次バリデーションを実行し CSV を保存

### urls.json
- バリデーション対象 URL を文字列配列で管理する
- 例：`["https://example.com/", "https://example.com/about"]`

---

## ■ DDoS 対策

| 対策 | 内容 |
|------|------|
| 逐次処理 | URL を 1 件ずつ順番に処理し、並列リクエストを行わない |
| ディレイ + ジッター | リクエスト間に `DELAY_MS` + ランダムな `JITTER_MS` を挿入 |
| タイムアウト | `TIMEOUT_MS` で強制切断 |
| 429 バックオフ | `429 Too Many Requests` 時は待機時間を段階的に増やしてリトライ |
| リダイレクト上限 | 最大 5 回まで（無限ループ防止） |
| User-Agent 明示 | `html-validate-bot/1.0 (private tool; not-for-production)` を設定 |

---

## ■ 環境変数による設定

| 変数 | 既定値 | 説明 |
|------|--------|------|
| `DELAY_MS` | 1000 | リクエスト間の基本待機時間（ms） |
| `JITTER_MS` | 500 | ランダムジッターの上限（ms） |
| `TIMEOUT_MS` | 10000 | 1 リクエストのタイムアウト（ms） |
| `MAX_RETRIES` | 3 | 429 時の最大リトライ回数 |
| `RETRY_WAIT_MS` | 5000 | 429 時の基本待機時間（ms） |
| `BASIC_AUTH_USER` | （なし） | Basic 認証のユーザー名（未設定時は認証なし） |
| `BASIC_AUTH_PASS` | （なし） | Basic 認証のパスワード（未設定時は認証なし） |

---

## ■ html-validate ルール設定

`html-validate-urls.js` 内の `HtmlValidate` コンストラクタで設定する。
ベースは `html-validate:recommended`。コードの有効行（コメントアウトされていない行）が `recommended` から意図的に上書きしている設定。

**明示的に `off` へ上書きしているルール**

| ルール | 理由 |
|--------|------|
| `script-type` | レガシーサイトに `<script type="text/javascript">` が多いため |
| `attr-quotes` | 属性値のクォートスタイルを問わない |
| `doctype-style` | DOCTYPE の大文字小文字スタイルを問わない |
| `no-inline-style` | CMS・外部プラグイン生成のインラインスタイルが多いため |
| `no-trailing-whitespace` | 行末スペースを問わない |
| `void-style` | `<br>` と `<br/>` どちらでも許容 |

上記以外のルールはすべて `html-validate:recommended` の既定値（多くが `error`）が適用される。
ルールの追加・変更は `html-validate-urls.js` の `rules` オブジェクトで行う。

特定セレクタのエラーを無視する場合は `ignoreSelectors` 配列に追記する。

---

## ■ 実装原則

- 外部パッケージは `html-validate` のみ。不要な依存を増やさない
- URL リストの変更は `urls.json` のみ編集する
- バリデーションルールの変更は `html-validate-urls.js` 内の `HtmlValidate` 設定で行う
- リクエスト処理は必ず逐次実行（`Promise.all` などで並列化しない）
- CSV 出力は `csv/` ディレクトリに自動保存される。ファイル名は `YYYYMMDDHHMMホスト名.csv`（ホスト名は `urls.json` の先頭 URL から自動取得）
- CSV の列：`url`・`status`・`line`・`column`・`severity`・`message`
- `urls.json` にはコメント（`//`）を書かない（JSON 仕様非対応）

---

## ■ バックアップ

バックアップを作成する場合の形式は以下の通りしっかりと時間を含めること：

`[YYYYMMDDHHMM][ファイル名].[拡張子].bak`
例：`202604231328html-validate-urls.js.bak`

バックアップファイルは `bu/` ディレクトリへ格納する。

---

## ■ ドキュメント自動更新ルール

`html-validate-urls.js` に仕様変更を加えた場合、**必ず同じタイミングで** 以下の 2 ファイルも整合性が取れるよう更新すること。

| 対象ファイル | 更新が必要な箇所の例 |
|---|---|
| `README.md` | 関数説明・CSV ファイル名形式・環境変数・出力例など |
| `.github/copilot-instructions.md` | 主要モジュールの関数シグネチャ・ファイル名形式・実装原則など |

**更新の判断基準：**
- 関数のシグネチャ（引数・戻り値）が変わった
- CSV のファイル名形式・列構成が変わった
- 環境変数の追加・削除・既定値変更があった
- 処理フロー（逐次/並列・ディレイ・リトライ等）が変わった
- ディレクトリ構成が変わった
