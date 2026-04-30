# html-validate-urls

指定した URL リストに対して HTML バリデーションを行うコマンドラインツールです。

## 概要

`urls.json` に記載した URL を順番に取得し、[html-validate](https://www.npmjs.com/package/html-validate) を使って HTML の文法チェックを行います。
エラーがある URL はエラー内容（行・列・メッセージ）をコンソールに出力し、問題のない URL は `[OK]` と表示します。

DDoS と誤認されないよう、逐次処理・リクエスト間ディレイ・タイムアウト・429 バックオフなどの対策を実装しています。

## 必要な環境

- Node.js v18 以上

## セットアップ

```bash
npm install
```

## 使い方

### 1. バリデーション対象の URL を設定する

`urls.json` を編集し、チェックしたい URL を配列で列挙します。

```json
[
  "https://example.com/",
  "https://example.com/about",
  "https://example.com/contact"
]
```

### 2. 実行する

```bash
node html-validate-urls.js
```

### 出力例

```
HTML バリデーション開始: 3 件
設定 → ディレイ: 1000ms, ジッター: ~500ms, タイムアウト: 10000ms

[OK] https://example.com/

[NG] https://example.com/about
  [ERROR] 行 12 列 5: Element <p> is not permitted as child of <ul>

[OK] https://example.com/contact

CSV 保存: /path/to/csv/202604301200example.com.csv

── 結果サマリー ──────────────────────────────────────────────────────────
  OK: 2 件 / NG: 1 件 / エラー: 0 件

完了
```

## 環境変数による設定

実行時に環境変数を指定することで動作を調整できます。

| 変数 | 既定値 | 説明 |
|------|--------|------|
| `DELAY_MS` | `1000` | リクエスト間の基本待機時間（ms） |
| `JITTER_MS` | `500` | ランダムジッターの上限（ms） |
| `TIMEOUT_MS` | `10000` | 1 リクエストのタイムアウト（ms） |
| `MAX_RETRIES` | `3` | 429 時の最大リトライ回数 |
| `RETRY_WAIT_MS` | `5000` | 429 時の基本待機時間（ms） |
| `BASIC_AUTH_USER` | （なし） | Basic 認証のユーザー名 |
| `BASIC_AUTH_PASS` | （なし） | Basic 認証のパスワード |

```bash
# 例: リクエスト間隔を 3 秒に延ばして実行
DELAY_MS=3000 node html-validate-urls.js

# 例: Basic 認証が必要なサイトを検証する
BASIC_AUTH_USER=username BASIC_AUTH_PASS=password node html-validate-urls.js
```

## 出力（CSV）

実行完了後、バリデーション結果が `csv/` ディレクトリに CSV ファイルとして保存されます。

**ファイル名形式：** `YYYYMMDDHHMMホスト名.csv`（例：`202604231328example.com.csv`）

ホスト名は `urls.json` の先頭 URL から自動取得されます。

**列構成：**

| 列 | 内容 |
|---|---|
| `url` | バリデーション対象の URL |
| `status` | `OK` / `NG` / `FETCH_ERROR` / `HTTP_xxx` |
| `line` | エラーの行番号 |
| `column` | エラーの列番号 |
| `severity` | `ERROR` または `WARN` |
| `message` | エラーメッセージ |

## バリデーションルールのカスタマイズ

`html-validate-urls.js` 内のルール設定で各ルールを `'error'` / `'warn'` / `'off'` に切り替えられます。

| 値 | 動作 |
|---|---|
| `'error'` | エラーとして検出・CSV に記録 |
| `'warn'` | 警告として検出（severity が WARN になる） |
| `'off'` | 無視（CSV に出力されない） |

```js
rules: {
  // recommended から意図的に off へ上書きしているルール
  'script-type':          'off',  // <script type="text/javascript"> の旧記法
  'attr-quotes':          'off',  // 属性値のクォートスタイル
  'doctype-style':        'off',  // DOCTYPE の大文字小文字スタイル
  'no-inline-style':      'off',  // インラインスタイル（CMS 生成のため）
  'no-trailing-whitespace': 'off', // 行末スペース
  'void-style':           'off',  // <br> vs <br/>

  // ルールを追加したい場合はここに記述
  // 'heading-level': 'error',
}
```

ルールの一覧は [html-validate 公式ドキュメント](https://html-validate.org/rules/) を参照してください。

特定セレクタのエラーを無視したい場合は `ignoreSelectors` 配列にセレクタを追加します。

```js
const ignoreSelectors = [
  '.some-plugin .has-error',
];
```
